[CmdletBinding()]
param(
  [ValidateRange(1024,65535)][int]$ListenPort = 3445,
  [ValidateRange(1024,65535)][int]$FrontendPort = 33122,
  [switch]$ValidateOnly
)

# Temporary candidate-only HTTPS bridge. It uses the existing CurrentUser\My
# certificate handle without exporting the private key, binds only 127.0.0.1,
# and forwards UI traffic only to the explicitly selected loopback frontend.
# Socket.IO and all HTTP Upgrade requests are rejected; realtime is not supported.

$ErrorActionPreference = 'Stop'
$thumbprint = '3FE5EFBE4DE2CF1B635CEE5343B4921612A797E6'
if ($ListenPort -eq $FrontendPort) { throw 'HTTPS listener and frontend ports must differ.' }
$listenerPortInUse = @(Get-NetTCPConnection -State Listen -LocalPort $ListenPort -ErrorAction SilentlyContinue)
if ($listenerPortInUse.Count -gt 0) { throw 'The requested HTTPS listener port is already in use; refusing to bind.' }
$upstreamAvailable = Test-NetConnection -ComputerName 127.0.0.1 -Port $FrontendPort -InformationLevel Quiet -WarningAction SilentlyContinue
if (-not $upstreamAvailable) { throw 'The candidate frontend upstream is not accepting loopback connections; refusing to start the bridge.' }
$store = [System.Security.Cryptography.X509Certificates.X509Store]::new(
  [System.Security.Cryptography.X509Certificates.StoreName]::My,
  [System.Security.Cryptography.X509Certificates.StoreLocation]::CurrentUser
)
$store.Open([System.Security.Cryptography.X509Certificates.OpenFlags]::ReadOnly)
try {
  $certificateMatches = $store.Certificates.Find(
    [System.Security.Cryptography.X509Certificates.X509FindType]::FindByThumbprint,
    $thumbprint,
    $false
  )
  if ($certificateMatches.Count -ne 1 -or -not $certificateMatches[0].HasPrivateKey) {
    throw 'Expected localhost certificate with accessible private key was not found in CurrentUser\My.'
  }
  $certificate = $certificateMatches[0]
  $nowUtc = [DateTime]::UtcNow
  $certificateValid = $certificate.Thumbprint -ceq $thumbprint -and $certificate.Subject -ceq 'CN=localhost' `
    -and $certificate.Issuer -ceq 'CN=localhost' -and $nowUtc -ge $certificate.NotBefore.ToUniversalTime() `
    -and $nowUtc -le $certificate.NotAfter.ToUniversalTime()
  if (-not $certificateValid) {
    throw 'Pinned localhost leaf certificate identity or validity did not match.'
  }

  $proxySource = @'
using System;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

public static class Op41CandidateHttpsProxy {
  private const int MaxHeaderBytes = 65536;
  private const long MaxBodyBytes = 8 * 1024 * 1024;
  private const int ListenPort = 3445;
  private const int FrontendPort = 33122;

  public static async Task Run(X509Certificate2 certificate) {
    var listener = new TcpListener(IPAddress.Loopback, ListenPort);
    listener.Start(16);
    Console.WriteLine("Op41 candidate HTTPS bridge listening on 127.0.0.1:" + ListenPort + "; UI -> 127.0.0.1:" + FrontendPort + "; Socket.IO/WebSocket blocked");
    while (true) {
      var client = await listener.AcceptTcpClientAsync();
      _ = Handle(client, certificate);
    }
  }

  private static async Task Handle(TcpClient client, X509Certificate2 certificate) {
    using (client)
    using (var tls = new SslStream(client.GetStream(), false)) {
      try {
        await tls.AuthenticateAsServerAsync(certificate, false, SslProtocols.Tls12 | SslProtocols.Tls13, false);
        var header = await ReadHeader(tls);
        if (header == null) return;
        var text = Encoding.ASCII.GetString(header);
        var lines = text.Substring(0, text.Length - 4).Split(new[] { "\r\n" }, StringSplitOptions.None);
        if (lines.Length == 0 || !lines[0].StartsWith("GET ", StringComparison.OrdinalIgnoreCase)
          && !lines[0].StartsWith("POST ", StringComparison.OrdinalIgnoreCase)
          && !lines[0].StartsWith("PUT ", StringComparison.OrdinalIgnoreCase)
          && !lines[0].StartsWith("PATCH ", StringComparison.OrdinalIgnoreCase)
          && !lines[0].StartsWith("DELETE ", StringComparison.OrdinalIgnoreCase)
          && !lines[0].StartsWith("HEAD ", StringComparison.OrdinalIgnoreCase)
          && !lines[0].StartsWith("OPTIONS ", StringComparison.OrdinalIgnoreCase)) {
          await WriteError(tls, 400, "Bad Request"); return;
        }
        var requestParts = lines[0].Split(' ');
        if (requestParts.Length < 2 || !requestParts[1].StartsWith("/", StringComparison.Ordinal)) {
          await WriteError(tls, 400, "Bad Request"); return;
        }
        var requestPath = requestParts[1].Split('?')[0];
        var isSocketIoPath = requestPath.Equals("/socket.io", StringComparison.OrdinalIgnoreCase)
          || requestPath.StartsWith("/socket.io/", StringComparison.OrdinalIgnoreCase);
        var hasUpgradeHeader = HasHeader(lines, "Upgrade");
        var isWebSocketUpgrade = HasHeaderToken(lines, "Upgrade", "websocket")
          && HasHeaderToken(lines, "Connection", "upgrade");
        if (isSocketIoPath || hasUpgradeHeader || isWebSocketUpgrade) {
          await WriteError(tls, 403, "Forbidden"); return;
        }
        if (hasUpgradeHeader && !isWebSocketUpgrade) {
          await WriteError(tls, 400, "Invalid WebSocket upgrade headers"); return;
        }
        if (isWebSocketUpgrade && !isSocketIoPath) {
          await WriteError(tls, 403, "WebSocket upgrade is limited to the Socket.IO path"); return;
        }

        long contentLength = 0;
        var hasContentLength = false;
        foreach (var line in lines) {
          if (line.StartsWith("Transfer-Encoding:", StringComparison.OrdinalIgnoreCase)) {
            await WriteError(tls, 501, "Chunked request bodies are not proxied by this bridge"); return;
          }
          if (line.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase)) {
            if (!long.TryParse(line.Substring(line.IndexOf(':') + 1).Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out contentLength)
              || contentLength < 0 || contentLength > MaxBodyBytes) {
              await WriteError(tls, 413, "Request body exceeds local bridge limit"); return;
            }
            hasContentLength = true;
          }
        }

        if (isWebSocketUpgrade && (hasContentLength && contentLength != 0)) {
          await WriteError(tls, 400, "WebSocket handshake must not include a request body"); return;
        }

        using (var upstream = new TcpClient(AddressFamily.InterNetwork)) {
          await upstream.ConnectAsync(IPAddress.Loopback, FrontendPort);
          using (var upstreamStream = upstream.GetStream()) {
            var forwarded = new StringBuilder();
            forwarded.AppendLine(lines[0]);
            for (var lineIndex = 1; lineIndex < lines.Length; lineIndex++) {
              var line = lines[lineIndex];
              if (line.StartsWith("X-Forwarded-Proto:", StringComparison.OrdinalIgnoreCase)
                || line.StartsWith("X-Forwarded-Host:", StringComparison.OrdinalIgnoreCase)) continue;
              if (!isWebSocketUpgrade && line.StartsWith("Connection:", StringComparison.OrdinalIgnoreCase)) continue;
              forwarded.AppendLine(line);
            }
            forwarded.AppendLine("X-Forwarded-Proto: https");
            forwarded.AppendLine("X-Forwarded-Host: localhost:" + ListenPort.ToString(CultureInfo.InvariantCulture));
            if (!isWebSocketUpgrade) forwarded.AppendLine("Connection: close");
            forwarded.AppendLine();
            var headerBytes = Encoding.ASCII.GetBytes(forwarded.ToString());
            await upstreamStream.WriteAsync(headerBytes, 0, headerBytes.Length);
            if (isWebSocketUpgrade) {
              await upstreamStream.FlushAsync();
              var handshake = await ReadHeader(upstreamStream);
              if (handshake == null) return;
              var handshakeText = Encoding.ASCII.GetString(handshake);
              await tls.WriteAsync(handshake, 0, handshake.Length);
              await tls.FlushAsync();
              if (!handshakeText.StartsWith("HTTP/1.1 101 ", StringComparison.OrdinalIgnoreCase)
                && !handshakeText.StartsWith("HTTP/1.0 101 ", StringComparison.OrdinalIgnoreCase)) {
                await upstreamStream.CopyToAsync(tls);
                await tls.FlushAsync();
                await tls.ShutdownAsync();
                return;
              }
              await RelayWebSocket(tls, upstreamStream, upstream);
              await tls.ShutdownAsync();
              return;
            }
            if (hasContentLength) await CopyExact(tls, upstreamStream, contentLength);
            await upstreamStream.FlushAsync();
            await upstreamStream.CopyToAsync(tls);
            await tls.FlushAsync();
            await tls.ShutdownAsync();
          }
        }
      } catch (IOException) { }
        catch (AuthenticationException) { }
        catch (ObjectDisposedException) { }
        catch (Exception) { }
    }
  }

  private static bool HasHeaderToken(string[] lines, string name, string token) {
    var prefix = name + ":";
    foreach (var line in lines) {
      if (!line.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) continue;
      var value = line.Substring(prefix.Length);
      foreach (var item in value.Split(',')) {
        if (item.Trim().Equals(token, StringComparison.OrdinalIgnoreCase)) return true;
      }
    }
    return false;
  }

  private static bool HasHeader(string[] lines, string name) {
    var prefix = name + ":";
    foreach (var line in lines) {
      if (line.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) return true;
    }
    return false;
  }

  private static async Task RelayWebSocket(Stream clientTls, Stream backend, TcpClient backendClient) {
    using (var cancellation = new CancellationTokenSource()) {
      var clientToBackend = clientTls.CopyToAsync(backend, 81920, cancellation.Token);
      var backendToClient = backend.CopyToAsync(clientTls, 81920, cancellation.Token);
      await Task.WhenAny(clientToBackend, backendToClient);
      cancellation.Cancel();
      try { await Task.WhenAll(clientToBackend, backendToClient); }
      catch (OperationCanceledException) { }
      catch (IOException) { }
      catch (ObjectDisposedException) { }
    }
    try { backendClient.Client.Shutdown(SocketShutdown.Both); } catch (Exception) { }
  }

  private static async Task<byte[]> ReadHeader(Stream stream) {
    using (var buffer = new MemoryStream()) {
      var one = new byte[1];
      while (buffer.Length < MaxHeaderBytes) {
        var read = await stream.ReadAsync(one, 0, 1);
        if (read == 0) return null;
        buffer.WriteByte(one[0]);
        var n = buffer.Length;
        if (n >= 4) {
          var b = buffer.GetBuffer();
          if (b[n - 4] == 13 && b[n - 3] == 10 && b[n - 2] == 13 && b[n - 1] == 10) return buffer.ToArray();
        }
      }
      return null;
    }
  }

  private static async Task CopyExact(Stream source, Stream destination, long count) {
    var buffer = new byte[8192];
    while (count > 0) {
      var read = await source.ReadAsync(buffer, 0, (int)Math.Min(buffer.Length, count));
      if (read == 0) throw new IOException("Incomplete request body");
      await destination.WriteAsync(buffer, 0, read);
      count -= read;
    }
  }

  private static async Task WriteError(Stream stream, int status, string message) {
    var body = Encoding.UTF8.GetBytes(message);
    var header = Encoding.ASCII.GetBytes("HTTP/1.1 " + status + " " + message + "\r\nConnection: close\r\nContent-Length: " + body.Length + "\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n");
    await stream.WriteAsync(header, 0, header.Length);
    await stream.WriteAsync(body, 0, body.Length);
    await stream.FlushAsync();
    if (stream is SslStream sslStream) await sslStream.ShutdownAsync();
  }
}
'@
  $proxySource = $proxySource.Replace('private const int ListenPort = 3445;', "private const int ListenPort = $ListenPort;")
  $proxySource = $proxySource.Replace('private const int FrontendPort = 33122;', "private const int FrontendPort = $FrontendPort;")
  Add-Type -ReferencedAssemblies System.Console,System.Net.Primitives,System.Net.Security,System.Net.Sockets,System.Security.Cryptography,System.Security.Cryptography.X509Certificates -TypeDefinition $proxySource
  if ($ValidateOnly) {
    Write-Output "CANDIDATE_HTTPS_PROXY_VALIDATION=PASS;parser=pass;csharp=compiled;cert=$thumbprint;loopback=127.0.0.1;listen_port=$ListenPort;listener_port=free;frontend_port=$FrontendPort;upstream=reachable;listener=not_started;websocket=blocked"
  } else {
    [Op41CandidateHttpsProxy]::Run($certificate).GetAwaiter().GetResult()
  }
} finally {
  $store.Close()
}
