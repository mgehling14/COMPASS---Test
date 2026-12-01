// Frontend-only snapshot of current COMPASS Client Profile choices.
// Parity-tested against clientProfile.ts; importing that data service here would load the SDK.
export const EXISTING_PROFILE_CHOICES = {
  "cmps_namedataquality": [
    "Full Name Reported",
    "Partial, street name, or code name reported",
    "Unknown/Not Reported",
    "Anonymous Profile"
  ],
  "cmps_dateofbirthknown": [
    "Full DOB",
    "Approximate or Partial DOB Reported",
    "Unknown/Not Reported"
  ],
  "cmps_race": [
    "American Indian or Alaska Native",
    "Asian",
    "Black or African American",
    "Native Hawaiian or Pacific Islander",
    "White",
    "Unknown/Not Reported"
  ],
  "cmps_ethnicity": [
    "Non-Hispanic/Non-Latin(a)(o)(x)",
    "Hispanic/Latin(a)(o)(x)",
    "Unknown/Not Reported"
  ],
  "cmps_primarylanguage": [
    "English",
    "Spanish",
    "French",
    "Other"
  ],
  "cmps_gender": [
    "Female",
    "Male",
    "A gender other than singularly female or male",
    "Transgender",
    "Questioning",
    "Unknown/Not Reported"
  ],
  "cmps_areyouausmilitaryveteran": [
    "Yes",
    "No",
    "Unknown/Not Reported"
  ],
  "cmps_disability": [
    "Physical",
    "Mental",
    "Developmental",
    "Deaf/Hard of Hearing"
  ],
  "cmps_bestdaystocontact": [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday"
  ],
  "cmps_besttimestocontact": [
    "Before 8AM",
    "Between 8AM - 10AM",
    "Between 10AM - 12PM",
    "Between 12PM - 2PM",
    "Between 2PM - 4PM",
    "Between 4PM - 6PM",
    "After 6PM",
    "Other"
  ]
} as const

// Existing householdHistory.ts choices, used on dated membership rather than the person.
export const EXISTING_HOUSEHOLD_RELATIONSHIPS = ['Self', 'Spouse/Partner', 'Family/Friend', 'Roommate', 'Child of HOH', 'Other'] as const

// Same state codes as the existing COMPASS address editor.
export const EXISTING_STATE_OPTIONS = ["AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY"] as const
