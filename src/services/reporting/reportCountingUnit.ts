export function reportCountingUnit(title: string): string {
  if (/hours/i.test(title)) return 'Measured in recorded hours. Each supporting service contributes its eligible recorded time.'
  if (/bednights/i.test(title)) return 'Measured in shelter bednights. A stay can contribute more than one night.'
  if (/distinct.*client|client.*count|recipients|requesting services|receiving services/i.test(title)) return 'Counts people according to this report’s eligibility rules. Multiple supporting rows can belong to one person.'
  if (/enrollment|program exits/i.test(title)) return 'Counts qualifying enrollments. A person can have multiple enrollments.'
  if (/service records|service occurrences/i.test(title)) return 'Counts qualifying service records. A person can receive multiple services.'
  if (/calls|encounters/i.test(title)) return 'Counts qualifying calls or encounters using this report’s grouping rules.'
  return 'Supporting rows explain the selected measure. The number of rows can differ from the total when records are grouped or deduplicated.'
}
