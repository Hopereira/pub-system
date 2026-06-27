// Caminho: backend/src/common/filters/http-exception.filter.ts
import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Algo não saiu como esperado. Tente novamente em instantes.';
    let details: any = null;
    let errorCode: string | null = null;
    let cause: string | null = null;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
      } else if (typeof exceptionResponse === 'object') {
        const raw = exceptionResponse as any;

        // ValidationPipe envia message como array de strings quando há múltiplos erros
        if (Array.isArray(raw.message)) {
          message = 'Confira os campos destacados antes de continuar.';
          details = raw.message.reduce((acc: Record<string, string>, msg: string) => {
            // Não expor PII nas mensagens de erro
            acc['_'] = acc['_'] ? acc['_'] : msg;
            return acc;
          }, {});
          // Estrutura mais rica: array → objeto sem campo explícito (não expõe nome do DTO)
          details = raw.message;
        } else {
          message = raw.message || message;
          details = null;
          errorCode = raw.errorCode || null;
          cause = raw.cause || null;
        }
      }

      if (status >= 500) {
        this.logger.error(
          `🔥 ERRO INTERNO: ${request.method} ${request.url} | Status: ${status} | ${message}`,
          exception instanceof Error ? exception.stack : undefined,
        );
      } else if (status >= 400) {
        this.logger.warn(
          `⚠️ ERRO CLIENTE: ${request.method} ${request.url} | Status: ${status} | ${message}`,
        );
      }
    } else {
      const errorMessage = exception instanceof Error ? exception.message : String(exception);
      const errorStack = exception instanceof Error ? exception.stack : undefined;
      const errorName = exception instanceof Error ? exception.name : 'Unknown';
      const errorType = (exception as any)?.type;

      // Erro nativo do body-parser do Express (PayloadTooLargeError)
      if (errorType === 'entity.too.large' || (exception as any)?.status === 413) {
        status = 413;
        message = 'Payload excede o limite permitido';
      } else {
        this.logger.error(
          `💥 EXCEÇÃO NÃO CAPTURADA: ${request.method} ${request.url} | ${errorName}: ${errorMessage}`,
          errorStack,
        );

        if (exception instanceof Error) {
          message = 'Algo não saiu como esperado. Tente novamente em instantes.';
        }
      }
    }

    if (status === 400 && details) {
      this.logger.warn(
        `🔍 VALIDAÇÃO FALHOU: ${request.method} ${request.url} | ${Array.isArray(details) ? details.length : 1} erro(s)`,
      );
    }

    response.status(status).json({
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url,
      method: request.method,
      message,
      ...(errorCode && { errorCode }),
      ...(cause && { cause }),
      ...(details && { errors: details }),
    });
  }
}
