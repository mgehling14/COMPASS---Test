const acronyms = new Map(['ID', 'DOB', 'DV', 'SV', 'VOCA', 'SAGE', 'TANF', 'DES', 'OVW', 'ACJC', 'SASP', 'YTD', 'MCBA', 'HMIS', 'TH', 'CSV', 'PDF', 'FOCUS', 'CAAFA', 'DVSTOP', 'DVHEART', 'REACH', 'FPL'].map(word => [word.toLowerCase(), word]))
export function reportColumnLabel(label: string): string {
  const text = label.replaceAll('_', ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim().toLowerCase()
  return text.replace(/\b[a-z]+\b/g, (word) => acronyms.get(word) || word[0].toUpperCase() + word.slice(1))
}
