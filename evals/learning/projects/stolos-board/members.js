import { formatShortDate } from "./dates.js";

export function memberRow(member) {
  return {
    name: member.name,
    joined: formatShortDate(member.joined),
    plan: member.plan,
  };
}

export function memberCount(members) {
  return members.filter((m) => m.plan !== "guest").length;
}
