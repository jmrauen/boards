import type { Card, ChecklistItem } from '../types';

/**
 * Returns the list of open (not yet completed) checklist items where the given
 * person is currently assigned. Used to block removing someone from a card
 * while they still have outstanding todos.
 */
export function getOpenTodosAssignedTo(
  card: Card,
  personId: number
): ChecklistItem[] {
  const blocking: ChecklistItem[] = [];
  for (const cl of card.checklists) {
    for (const item of cl.items) {
      if (!item.completed && item.assignee?.id === personId) {
        blocking.push(item);
      }
    }
  }
  return blocking;
}
