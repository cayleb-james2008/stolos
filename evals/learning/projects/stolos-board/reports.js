import { formatDate, formatDateTime } from "./dates.js";

export function reportHeader(report) {
  return {
    title: report.title,
    period: formatDate(report.from) + " to " + formatDate(report.to),
  };
}

export function csvRow(report) {
  return [report.title, formatDateTime(report.from), formatDateTime(report.to)].join(",");
}

export function reportCount(reports) {
  return reports.length;
}
