-- «Checked by a human»: a reviewer (in Gortach) has checked what the bank says of an entity, or
-- Gortach marked it so after the reviewer changed it. The mark lives in the bank only: the export
-- and the submission package leave it out. Persons only for now; another kind of entity comes with
-- a migration that widens the check, and the rows already written stay as they are.
create table verification (
  kind       text not null check (kind in ('person')),
  entity_id  integer not null,
  checked_at text not null check (trim(checked_at) <> ''),
  primary key (kind, entity_id)
) strict;

-- The key is polymorphic, so a foreign key cannot hold it: the triggers do.
create trigger verification_person_insert before insert on verification when new.kind = 'person'
begin
  select raise(abort, 'a verification mark needs an existing person')
   where not exists (select 1 from person where id = new.entity_id);
end;

create trigger verification_person_update before update of kind, entity_id on verification
  when new.kind = 'person'
begin
  select raise(abort, 'a verification mark needs an existing person')
   where not exists (select 1 from person where id = new.entity_id);
end;

create trigger verification_person_delete after delete on person
begin
  delete from verification where kind = 'person' and entity_id = old.id;
end;
