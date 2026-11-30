// Addresses that may and may not get an account, shared by the form tests
// (lib/auth/validation.test.ts) and the database tests (supabase/database.test.ts), so both
// sides of the rule are tested against the same list. Only imported by tests.

export const ACCEPTED_ACCOUNT_EMAILS = [
  "s.student@student.tudelft.nl",
  "S.Student@Student.TUDelft.nl",
  "j.doe@tudelft.nl",
  "J.Doe@TUDelft.NL",
  "a@tudelft.nl",
];

export const REFUSED_ACCOUNT_EMAILS = [
  "someone@gmail.com",
  "someone@ewi.tudelft.nl",
  "someone@x.student.tudelft.nl",
  "someone@tudelft.nl.evil.com",
  "someone@student.tudelft.nl.x",
  "someone@student.tudelft.nl.evil.com",
  "someone@nottudelft.nl",
  "someone@studenttudelft.nl",
  "someone@tudelftXnl",
  "someone@student.tudelftXnl",
  "someone+2@student.tudelft.nl",
  "someone+2@tudelft.nl",
];
