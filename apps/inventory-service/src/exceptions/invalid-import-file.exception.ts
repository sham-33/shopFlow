import { DomainException } from '@app/common';
import { ERRORS } from '../constants/errors.js';
import type { ImportFileProblem } from '../domain/enums.js';

/** The upload was refused before any row was read; `details.problem` says why. */
export class InvalidImportFileException extends DomainException {
  constructor(problem: ImportFileProblem, extra: Record<string, unknown> = {}) {
    super(ERRORS.INVALID_IMPORT_FILE, { details: { problem, ...extra } });
  }
}
