import { Injectable } from '@nestjs/common';
import { Storage } from '@google-cloud/storage';

/** Shared ADC-backed GCS client. Uses runtime identity when no dev ADC env is set. */
@Injectable()
export class GcsClientProvider {
  readonly storage = new Storage();
}
