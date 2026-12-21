export function formatTask(task) {
  return task.id + ". [" + (task.done ? "x" : " ") + "] " + task.title;
}
