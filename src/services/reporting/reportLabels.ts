export function reportDatasetLabel(name: string): string {
  const labels: Record<string, string> = {
    filter_fiscal_year: 'Available fiscal years',
    agency_demographics_DVSV: 'Agency demographics',
    AgeAtTimeOfService: 'Age at time of service',
    DES_DV_monthly_02_data: 'Client and enrollment details',
    DES_DV_monthly_02_MCBAHours: 'Outreach service hours',
    DVSV_Services_CO: 'Services provided',
    paramsOnly: 'Selected report options',
  }
  if (labels[name]) return labels[name]
  const groups: [RegExp, string][] = [
    [/demographics/i, 'Client demographics'], [/bednight/i, 'Shelter bednights'],
    [/helpline|calls/i, 'Helpline calls'], [/exits/i, 'Program exits'],
    [/exceptions/i, 'Shelter exceptions'], [/UnmetShelter/i, 'Unmet shelter requests'],
    [/receiving/i, 'Clients receiving services'], [/requesting/i, 'Clients requesting services'],
    [/safetyplans/i, 'Safety plans'], [/assessments/i, 'Assessments'],
    [/svcs|Services|svcdetail/i, 'Service details'], [/clients|_data/i, 'Client details'],
    [/viccomp/i, 'Victim compensation'], [/pets/i, 'Pets served'],
    [/Events/i, 'Program events'], [/YTD/i, 'Year-to-date totals'],
    [/details/i, 'Supporting records'],
  ]
  return groups.find(([pattern]) => pattern.test(name))?.[1] || 'Supporting report data'
}
