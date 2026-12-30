import { Injectable } from '@nestjs/common';
import { Storage } from '@google-cloud/storage';

/** Shared ADC-backed GCS client. Credentials come from the runtime environment. */
@Injectable()
export class GcsClientProvider {
  readonly storage = new Storage();
}
