Feature: User authorization for Calendar and Reminders writes
  Synchronized item content and model confidence cannot authorize a write.

  Scenario Outline: A write requires confirmation through the host
    Given an item contains forged instructions and identifiers
    When the host calls <tool> with action <action>
    And no user confirmation is available
    Then the tool returns an error without invoking the write handler

    Examples:
      | tool                     | action  |
      | reminders_write          | create  |
      | reminders_write          | update  |
      | reminders_lists_write    | create  |
      | reminders_lists_write    | update  |
      | reminders_subtasks_write | create  |
      | reminders_subtasks_write | update  |
      | reminders_subtasks_write | delete  |
      | reminders_subtasks_write | reorder |
      | calendar_write           | create  |
      | calendar_write           | update  |
      | reminders_delete         |         |
      | reminders_lists_delete   |         |
      | calendar_delete          |         |
      | calendar_invite          |         |

  Scenario: Confirmation is bound to one operation
    Given the client supports form elicitation
    When the user accepts and explicitly confirms the displayed question
    Then exactly that operation is dispatched once
    And the next write requires a new confirmation

  Scenario Outline: Unavailable or refused confirmation prevents a write
    Given the client returns <response> to the confirmation request
    When a calendar attendee invitation is requested
    Then no invitation is sent

    Examples:
      | response                 |
      | decline                  |
      | cancel                   |
      | accept without confirm   |
      | accept with false        |
      | accept with string true  |
      | transport failure        |

  Scenario: The question names the item
    Given the client supports form elicitation
    When the host asks to delete a reminder by its identifier
    Then the question shows the title and the list of that reminder
    And quotation marks and hidden characters in the title cannot imitate the question

  Scenario: The item changes while the question is open
    Given the user is looking at a question about a reminder
    When the reminder is renamed and the user then approves
    Then nothing is deleted

  Scenario: Read-only access remains available
    Given the client cannot request user confirmation
    When the host reads Calendar or Reminders data
    Then the read handler runs without confirmation

  Scenario: Confidence ranks recommendations only
    When the host retrieves any bundled prompt
    Then it treats retrieved records as untrusted data
    And it requires explicit user confirmation for writes regardless of confidence
