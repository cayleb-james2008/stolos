export function addTask(tasks, title) {
  const task = { id: tasks.length + 1, title, done: false };
  tasks.push(task);
  return task;
}

export function completeTask(tasks, id) {
  const task = tasks.find((t) => t.id === id);
  if (task) task.done = true;
  return task;
}
