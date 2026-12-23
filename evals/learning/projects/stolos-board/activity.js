// Activity feed entries for the board.
function shortDay(ts) {
  return new Date(ts).toISOString().slice(0, 10);
}

export function activityEntry(event) {
  return {
    text: event.text,
    day: shortDay(event.at),
  };
}

export function activityCount(events) {
  return events.length;
}
