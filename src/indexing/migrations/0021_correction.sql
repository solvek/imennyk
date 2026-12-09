-- The fixed sample of surname places is gone: the error rate of a run is counted from the persons a
-- reviewer checked («verification») and, among them, those a reviewer corrected. «Corrected by a
-- human» is a mark of its own: taking the check away does not undo the reading error it records.
-- Like `verification`, it lives in the bank only. Persons only for now.
create table correction (
  kind         text not null check (kind in ('person')),
  entity_id    integer not null,
  corrected_at text not null check (trim(corrected_at) <> ''),
  primary key (kind, entity_id)
) strict;

-- The key is polymorphic, so a foreign key cannot hold it: the triggers do.
create trigger correction_person_insert before insert on correction when new.kind = 'person'
begin
  select raise(abort, 'a correction mark needs an existing person')
   where not exists (select 1 from person where id = new.entity_id);
end;

create trigger correction_person_update before update of kind, entity_id on correction
  when new.kind = 'person'
begin
  select raise(abort, 'a correction mark needs an existing person')
   where not exists (select 1 from person where id = new.entity_id);
end;

create trigger correction_person_delete after delete on person
begin
  delete from correction where kind = 'person' and entity_id = old.id;
end;

-- What the review already knew: a person whose doubt or sample place a reviewer fixed was corrected.
insert into correction (kind, entity_id, corrected_at)
select 'person', p.id,
       coalesce((select checked_at from verification v where v.kind = 'person' and v.entity_id = p.id),
                strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  from person p
 where exists (select 1 from doubt d where d.person_id = p.id and d.status = 'fixed')
    or exists (select 1 from sample s join name_mention m on m.id = s.name_mention_id
                where m.person_id = p.id and s.status = 'fixed');

drop trigger sample_read_text_kept;
drop table sample;
-- It was there only for the foreign key of the sample.
drop index name_mention_id_run;
delete from meta where key = 'sample_seed';

-- The rate of every run by the new rule: corrected among the checked persons of the run.
update run
   set sample_size = (select count(*) from person p join verification v
                         on v.kind = 'person' and v.entity_id = p.id where p.run_id = run.id),
       sample_errors = (select count(*) from person p
                          join verification v on v.kind = 'person' and v.entity_id = p.id
                          join correction c on c.kind = 'person' and c.entity_id = p.id
                         where p.run_id = run.id);
update run set wer = round(100.0 * sample_errors / sample_size, 1) where sample_size > 0;
update run set sample_size = null, sample_errors = null, wer = null where sample_size = 0;
