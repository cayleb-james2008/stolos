import test from "node:test";
import assert from "node:assert/strict";
import { addTask, completeTask } from "../src/tasks.js";
import { formatTask } from "../src/view.js";

test("adds and formats an open task", () => {
  const tasks = [];
  const task = addTask(tasks, "Buy milk");
  assert.equal(formatTask(task), "1. [ ] Buy milk");
});

test("marks a task done", () => {
  const tasks = [];
  addTask(tasks, "Pay rent");
  completeTask(tasks, 1);
  assert.equal(formatTask(tasks[0]), "1. [x] Pay rent");
});
