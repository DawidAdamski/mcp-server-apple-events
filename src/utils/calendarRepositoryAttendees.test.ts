/**
 * calendarRepositoryAttendees.test.ts
 * The approved event and the event in Calendar must be the same one.
 */

import { addAttendeesToEvent } from './appleScriptAttendees.js';
import { calendarRepository } from './calendarRepository.js';
import { executeEventCliJson } from './eventCli.js';

jest.mock('./eventCli.js');
jest.mock('./appleScriptAttendees.js');

const mockCli = executeEventCliJson as jest.MockedFunction<
  typeof executeEventCliJson
>;
const mockApple = addAttendeesToEvent as jest.MockedFunction<
  typeof addAttendeesToEvent
>;

const EVENT = {
  id: 'CAL:EVT',
  title: 'MKTG 300 — Class 1',
  startDate: '2026-08-31T12:55:00-04:00',
  endDate: '2026-08-31T14:10:00-04:00',
  calendar: 'Work / Projects',
  isAllDay: false,
};

beforeEach(() => {
  mockCli.mockReset();
  mockApple.mockReset();
});

describe('calendarRepository.addAttendees', () => {
  it('names the event in Calendar by its UID', async () => {
    mockCli.mockResolvedValue(EVENT as never);

    await expect(
      calendarRepository.addAttendees('CAL:EVT', ['a@b.com', 'c@d.com']),
    ).resolves.toMatchObject({ title: EVENT.title });

    expect(mockCli.mock.calls).toEqual([
      [['calendar', 'get', '--id=CAL:EVT', '--json']],
    ]);
    expect(mockApple).toHaveBeenCalledWith({
      calendarName: 'Work / Projects',
      uid: 'EVT',
      title: 'MKTG 300 — Class 1',
      emails: ['a@b.com', 'c@d.com'],
    });
  });

  it('keeps a colon in the UID, so that it cannot name another event', async () => {
    mockCli.mockResolvedValue({ ...EVENT, id: 'CAL:x:VICTIM' } as never);
    await calendarRepository.addAttendees('CAL:x:VICTIM', ['a@b.com']);
    expect(mockApple.mock.calls[0]?.[0].uid).toBe('x:VICTIM');
  });

  it.each([
    'local',
    'CAL:EVT/RID=798282000',
  ])('invites nobody to %s, which Calendar cannot name', async (id) => {
    mockCli.mockResolvedValue({ ...EVENT, id } as never);
    await expect(
      calendarRepository.addAttendees(id, ['a@b.com']),
    ).rejects.toThrow(/Nothing was changed/);
    expect(mockApple).not.toHaveBeenCalled();
  });

  it('invites nobody when the event is not found', async () => {
    mockCli.mockRejectedValue(new Error('Not found'));
    await expect(
      calendarRepository.addAttendees('CAL:MISSING', ['a@b.com']),
    ).rejects.toThrow('Not found');
    expect(mockApple).not.toHaveBeenCalled();
  });
});

/**
 * Regression from PR review: span and occurrenceDate are contradictory, and
 * routing on occurrenceDate silently dropped span.
 */
describe('handleDeleteCalendarEvent — span vs occurrenceDate', () => {
  it('refuses a call carrying both rather than ignoring span', async () => {
    const { handleDeleteCalendarEvent } = await import(
      '../tools/handlers/calendarHandlers.js'
    );
    const result = await handleDeleteCalendarEvent({
      action: 'delete',
      id: 'CAL:EVT',
      span: 'future-events',
      occurrenceDate: '2026-09-21T09:00:00',
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toMatch(
      /either span or occurrenceDate/i,
    );
  });
});
