/** The main agent is the coordinator, whatever the event calls it. The name also picks the avatar. */
export const askerName = (from: string): string => (!from || from === "main" ? "coordinator" : from);

/** "tests-runner" as a name to read: "Tests runner". */
export const crewName = (name: string): string => {
  const words = name.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
