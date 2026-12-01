import { DomainException } from '@app/common';
import { ERRORS } from '../constants/errors.js';

export class ImportJobNotFoundException extends DomainException {
  constructor(jobId: string) {
    super(ERRORS.IMPORT_JOB_NOT_FOUND, { details: { jobId } });
  }
}
