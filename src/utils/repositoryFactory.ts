import type {
  ICalendarRepository,
  IReminderRepository,
} from '../types/repository.js';
import { calendarRepository } from './calendarRepository.js';
import { reminderRepository } from './reminderRepository.js';

export interface Repositories {
  calendar: ICalendarRepository;
  reminder: IReminderRepository;
}

const LOCAL: Repositories = {
  calendar: calendarRepository,
  reminder: reminderRepository,
};
let repositories = LOCAL;

export function getRepositories(): Repositories {
  return repositories;
}

/**
 * Replaces the repositories, or restores the local ones with `undefined`.
 * Only for the evaluation server in `evals/` and for tests.
 */
export function __setRepositories(repos: Repositories | undefined): void {
  repositories = repos ?? LOCAL;
}
