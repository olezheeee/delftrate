-- Nudge: the company of a contact, as text.
--
-- Asked for with the contact list (apogee#9, 4 December) and not added until now: Nudge reads
-- and writes this column, so without it the Contacts and Map tabs, the LinkedIn ZIP import
-- and the LinkedIn connection's "connections become contacts" all fail.
--
-- Students cannot add rows to nudge.companies, so company_id alone loses the company of most
-- contacts. company_id stays, set when the name matches a known company. The same pair as on
-- nudge.applications. 300 characters: what Nudge's LinkedIn import lets through.
-- Access does not change: students already have their own rows of this table, all columns.

alter table nudge.contacts
  add column company_name text
    constraint contacts_company_name_length check (char_length(company_name) <= 300);
