update public.pending_contacts p
set status = 'resolved',
    resolved_contact_id = c.id,
    resolved_vat_id = c.vat_id
from (
  select distinct on (lower(btrim(name))) lower(btrim(name)) as key, id, vat_id, client_id
  from public.contacts
  order by lower(btrim(name)), (vat_id is null), name
) c
where p.status = 'waiting'
  and p.client_id = c.client_id
  and lower(btrim(p.vendor_name_extracted)) = c.key;

update public.exceptions e
set resolved_at = now(),
    resolved_by_note = 'Kontakt inzwischen in Lexware vorhanden'
where e.type = 'missing_vat_id'
  and e.resolved_at is null
  and exists (
    select 1 from public.pending_contacts p
    where p.id = e.reference_id and p.status = 'resolved'
  );