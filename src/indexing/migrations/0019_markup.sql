-- Markup of scans (bank v19, docs/changes/contracts/bank-v19.md): `layout` is one markup of one
-- scan, `segment` an element of it (record, line, word) with a polygon in fractions of the scan.
-- It replaces `box` (pixel rectangles) and `text_line`; everything in them becomes segments and
-- every entity points at one segment. The whole change is one migration: one exchange version.

-- A box marked wrong has no place in the markup; stop rather than lose the mark silently.
create temp table _guard (n integer not null);
create temp trigger _guard_wrong before insert on _guard
begin
  select raise(abort, 'box.wrong = 1 is not carried into the markup: clear or delete those boxes first')
   where new.n > 0;
end;
insert into _guard select count(*) from box where wrong = 1;

create table layout (
  id         integer primary key,
  scan_id    integer not null references scan (id),
  version    integer not null check (version >= 1),
  origin     text not null check (origin in ('model', 'reading', 'manual')),
  tool       text check (tool is null or trim(tool) <> ''),
  created_at text not null,
  unique (scan_id, version)
) strict;

create table segment (
  id        integer primary key,
  layout_id integer not null references layout (id),
  kind      text not null check (kind in ('record', 'line', 'word')),
  parent_id integer references segment (id),
  ord       integer not null check (ord >= 1),
  polygon   text,
  x0        real check (x0 between 0 and 1),
  y0        real check (y0 between 0 and 1),
  x1        real check (x1 between 0 and 1),
  y1        real check (y1 between 0 and 1),
  text      text check (text is null or text <> ''),
  run_id    integer references run (id),
  check (polygon is not null or text is not null),
  check ((polygon is null) = (x0 is null) and (polygon is null) = (y0 is null)
     and (polygon is null) = (x1 is null) and (polygon is null) = (y1 is null)),
  check (x0 < x1 and y0 < y1),
  check (kind <> 'record' or parent_id is null),
  check (parent_id is null or parent_id <> id)
) strict;

create index segment_layout on segment (layout_id);
create index segment_parent on segment (parent_id) where parent_id is not null;
-- Reading order does not repeat among the children of one parent (ids start at 1, so 0 is none).
create unique index segment_ord on segment (layout_id, coalesce(parent_id, 0), ord);

-- The polygon: a JSON array of at least three [x, y] points within 0–1, written canonically
-- (no spaces, at most six decimals, no padding zeros), and the frame equals its bounds.
create trigger segment_polygon_insert before insert on segment when new.polygon is not null
begin
  select raise(abort, 'segment polygon must be a JSON array of at least three points')
   where not json_valid(new.polygon) or json_type(new.polygon) <> 'array'
      or json_array_length(new.polygon) < 3;
  select raise(abort, 'segment polygon points must be [x, y] with both within 0–1')
   where exists (
     select 1 from json_each(new.polygon) p
      where p.type <> 'array' or json_array_length(p.value) <> 2
         or json_type(p.value, '$[0]') not in ('integer', 'real')
         or json_type(p.value, '$[1]') not in ('integer', 'real')
         or json_extract(p.value, '$[0]') not between 0 and 1
         or json_extract(p.value, '$[1]') not between 0 and 1);
  select raise(abort, 'segment polygon must be canonical: no spaces, at most six decimals, no padding zeros')
   where trim(new.polygon, '[],.0123456789') <> ''
      or new.polygon glob '*[0-9]0[],]*' or new.polygon glob '*.[],]*'
      or new.polygon glob '*.0[],]*' or new.polygon glob '*[[,]0[0-9]*'
      or new.polygon glob '*[[,].*'
      or exists (
        select 1 from json_each(new.polygon) p, json_each(p.value) c
         where c.value <> cast(round(c.value * 1000000) as integer) / 1000000.0);
  select raise(abort, 'segment frame must equal the bounds of its polygon')
   where new.x0 <> (select min(json_extract(value, '$[0]')) from json_each(new.polygon))
      or new.y0 <> (select min(json_extract(value, '$[1]')) from json_each(new.polygon))
      or new.x1 <> (select max(json_extract(value, '$[0]')) from json_each(new.polygon))
      or new.y1 <> (select max(json_extract(value, '$[1]')) from json_each(new.polygon));
end;

create trigger segment_polygon_update before update of polygon, x0, y0, x1, y1 on segment
  when new.polygon is not null
begin
  select raise(abort, 'segment polygon must be a JSON array of at least three points')
   where not json_valid(new.polygon) or json_type(new.polygon) <> 'array'
      or json_array_length(new.polygon) < 3;
  select raise(abort, 'segment polygon points must be [x, y] with both within 0–1')
   where exists (
     select 1 from json_each(new.polygon) p
      where p.type <> 'array' or json_array_length(p.value) <> 2
         or json_type(p.value, '$[0]') not in ('integer', 'real')
         or json_type(p.value, '$[1]') not in ('integer', 'real')
         or json_extract(p.value, '$[0]') not between 0 and 1
         or json_extract(p.value, '$[1]') not between 0 and 1);
  select raise(abort, 'segment polygon must be canonical: no spaces, at most six decimals, no padding zeros')
   where trim(new.polygon, '[],.0123456789') <> ''
      or new.polygon glob '*[0-9]0[],]*' or new.polygon glob '*.[],]*'
      or new.polygon glob '*.0[],]*' or new.polygon glob '*[[,]0[0-9]*'
      or new.polygon glob '*[[,].*'
      or exists (
        select 1 from json_each(new.polygon) p, json_each(p.value) c
         where c.value <> cast(round(c.value * 1000000) as integer) / 1000000.0);
  select raise(abort, 'segment frame must equal the bounds of its polygon')
   where new.x0 <> (select min(json_extract(value, '$[0]')) from json_each(new.polygon))
      or new.y0 <> (select min(json_extract(value, '$[1]')) from json_each(new.polygon))
      or new.x1 <> (select max(json_extract(value, '$[0]')) from json_each(new.polygon))
      or new.y1 <> (select max(json_extract(value, '$[1]')) from json_each(new.polygon));
end;

-- The parent is of the same markup and of an older kind, and the child lies within its frame.
-- Both directions are checked: a merge inserts rows by id, so a child may come before its parent.
create trigger segment_tree_insert before insert on segment
begin
  select raise(abort, 'segment parent must be of the same layout and of an older kind')
   where exists (
     select 1 from segment p where p.id = new.parent_id
        and (p.layout_id <> new.layout_id
             or not ((new.kind = 'line' and p.kind = 'record')
                     or (new.kind = 'word' and p.kind in ('line', 'record')))));
  select raise(abort, 'segment must lie within the frame of its parent')
   where exists (
     select 1 from segment p where p.id = new.parent_id and p.x0 is not null and new.x0 is not null
        and (new.x0 < p.x0 or new.y0 < p.y0 or new.x1 > p.x1 or new.y1 > p.y1));
  select raise(abort, 'segment parent must be of the same layout and of an older kind')
   where exists (
     select 1 from segment c where c.parent_id = new.id
        and (c.layout_id <> new.layout_id
             or not ((c.kind = 'line' and new.kind = 'record')
                     or (c.kind = 'word' and new.kind in ('line', 'record')))));
  select raise(abort, 'segment must lie within the frame of its parent')
   where exists (
     select 1 from segment c where c.parent_id = new.id and c.x0 is not null and new.x0 is not null
        and (c.x0 < new.x0 or c.y0 < new.y0 or c.x1 > new.x1 or c.y1 > new.y1));
end;

create trigger segment_tree_update before update of layout_id, kind, parent_id, x0, y0, x1, y1 on segment
begin
  select raise(abort, 'segment parent must be of the same layout and of an older kind')
   where exists (
     select 1 from segment p where p.id = new.parent_id
        and (p.layout_id <> new.layout_id
             or not ((new.kind = 'line' and p.kind = 'record')
                     or (new.kind = 'word' and p.kind in ('line', 'record')))));
  select raise(abort, 'segment must lie within the frame of its parent')
   where exists (
     select 1 from segment p where p.id = new.parent_id and p.x0 is not null and new.x0 is not null
        and (new.x0 < p.x0 or new.y0 < p.y0 or new.x1 > p.x1 or new.y1 > p.y1));
  select raise(abort, 'segment parent must be of the same layout and of an older kind')
   where exists (
     select 1 from segment c where c.parent_id = old.id and c.id <> old.id
        and (c.layout_id <> new.layout_id
             or not ((c.kind = 'line' and new.kind = 'record')
                     or (c.kind = 'word' and new.kind in ('line', 'record')))));
  select raise(abort, 'segment must lie within the frame of its parent')
   where exists (
     select 1 from segment c where c.parent_id = old.id and c.id <> old.id
        and c.x0 is not null and new.x0 is not null
        and (c.x0 < new.x0 or c.y0 < new.y0 or c.x1 > new.x1 or c.y1 > new.y1));
end;

-- Coordinates of segments count from the scan of their layout: it does not move under them.
create trigger layout_scan_kept before update of scan_id on layout
  when new.scan_id <> old.scan_id and exists (select 1 from segment where layout_id = old.id)
begin
  select raise(abort, 'the scan of a layout with segments does not change');
end;

-- Carrying v18 over. The unit is the pair (box, text line): an entity could point at both.
-- An entity with a line and no box of its own points at the line itself, with the line's box.
create temp table _ref (bk integer not null, lk integer not null, tbl text not null);
insert into _ref
  select coalesce(e.box_id, t.box_id, 0), coalesce(e.line_id, 0), e.tbl
    from (
      select box_id, line_id, 'person' as tbl from person
      union all select box_id, line_id, 'event' from event
      union all select box_id, line_id, 'tie' from tie
      union all select box_id, line_id, 'place' from place
      union all select box_id, line_id, 'name_mention' from name_mention
      union all select box_id, null, 'doubt' from doubt
      union all select box_id, null, 'attribute' from attribute
    ) e
    left join text_line t on t.id = e.line_id
   where e.box_id is not null or e.line_id is not null;
create index _ref_key on _ref (bk, lk);

-- Every pair once: every text line (its text never disappears), every referenced pair, and every
-- box no one points at.
create temp table _pair (bk integer not null, lk integer not null, primary key (bk, lk));
insert or ignore into _pair select coalesce(box_id, 0), id from text_line;
insert or ignore into _pair select bk, lk from _ref;
insert or ignore into _pair select id, 0 from box where id not in (select bk from _pair);

-- Position, origin and text of each pair; fractions in millionths, rounded half up in integers.
create temp table _place as
  select p.bk, p.lk,
         coalesce(b.scan_id, t.scan_id) as scan_id,
         case b.origin when 'htr_line' then 'model' when 'manual' then 'manual' else 'reading' end
           as origin,
         case when b.id is null then null else (2 * b.x * 1000000 + s.width) / (2 * s.width) end as mx0,
         case when b.id is null then null else (2 * b.y * 1000000 + s.height) / (2 * s.height) end as my0,
         case when b.id is null then null else (2 * (b.x + b.w) * 1000000 + s.width) / (2 * s.width) end
           as mx1,
         case when b.id is null then null else (2 * (b.y + b.h) * 1000000 + s.height) / (2 * s.height) end
           as my1,
         t.text, t.run_id
    from _pair p
    left join box b on b.id = p.bk
    left join text_line t on t.id = p.lk
    join scan s on s.id = coalesce(b.scan_id, t.scan_id);

-- One layout per scan and origin; versions in the order reading, model, manual.
create temp table _layout as
  select row_number() over (order by scan_id, version) as id, scan_id, origin, version
    from (
      select scan_id, origin,
             row_number() over (
               partition by scan_id
               order by case origin when 'reading' then 1 when 'model' then 2 else 3 end) as version
        from (select distinct scan_id, origin from _place));

insert into layout (id, scan_id, version, origin, tool, created_at)
  select id, scan_id, version, origin, case origin when 'model' then 'htr' end,
         coalesce((select min(started_at) from run), '1970-01-01T00:00:00Z')
    from _layout order by id;

create temp table _seg as
  select row_number() over (
           order by l.id, c.mx0 is null, c.my0, c.mx0, c.bk = 0, c.bk, c.lk <> 0, c.lk) as id,
         row_number() over (
           partition by l.id
           order by c.mx0 is null, c.my0, c.mx0, c.bk = 0, c.bk, c.lk <> 0, c.lk) as ord,
         l.id as layout_id, c.*
    from _place c join _layout l on l.scan_id = c.scan_id and l.origin = c.origin;
create unique index _seg_key on _seg (bk, lk);

insert into segment (id, layout_id, kind, parent_id, ord, polygon, x0, y0, x1, y1, text, run_id)
  select id, layout_id,
         case
           when exists (select 1 from _ref r where r.bk = g.bk and r.lk = g.lk and r.tbl = 'event')
             then 'record'
           when exists (select 1 from _ref r where r.bk = g.bk and r.lk = g.lk)
            and not exists (
              select 1 from _ref r where r.bk = g.bk and r.lk = g.lk
                 and r.tbl not in ('name_mention', 'doubt', 'place'))
             then 'word'
           else 'line'
         end,
         null, ord,
         case when mx0 is null then null else
           '[[' || fx0 || ',' || fy0 || '],[' || fx1 || ',' || fy0 || '],['
                || fx1 || ',' || fy1 || '],[' || fx0 || ',' || fy1 || ']]'
         end,
         mx0 / 1000000.0, my0 / 1000000.0, mx1 / 1000000.0, my1 / 1000000.0, text, run_id
    from (
      select s.*,
             case mx0 when 1000000 then '1' else rtrim(rtrim(printf('0.%06d', mx0), '0'), '.') end as fx0,
             case my0 when 1000000 then '1' else rtrim(rtrim(printf('0.%06d', my0), '0'), '.') end as fy0,
             case mx1 when 1000000 then '1' else rtrim(rtrim(printf('0.%06d', mx1), '0'), '.') end as fx1,
             case my1 when 1000000 then '1' else rtrim(rtrim(printf('0.%06d', my1), '0'), '.') end as fy1
        from _seg s
    ) g
   order by id;

-- Entity tables: `box_id` and `line_id` give way to `segment_id` (same ids, same order of rows).
create table place_new (
  id         integer primary key,
  run_id     integer not null references run (id),
  scan_id    integer not null references scan (id),
  segment_id integer references segment (id),
  name       text not null check (name <> ''),
  type       text check (type is null or type in ('country', 'region', 'district', 'volost', 'parish', 'settlement', 'colony', 'hamlet', 'church', 'cemetery', 'street', 'building'))
) strict;
insert into place_new (id, run_id, scan_id, segment_id, name, type)
  select e.id, e.run_id, e.scan_id,
         (select g.id from _seg g
           where g.bk = coalesce(e.box_id, (select box_id from text_line where id = e.line_id), 0)
             and g.lk = coalesce(e.line_id, 0)),
         e.name, e.type
    from place e order by e.id;

create table person_new (
  id         integer primary key,
  run_id     integer not null references run (id),
  scan_id    integer not null references scan (id),
  segment_id integer references segment (id),
  gender     text check (gender is null or gender in ('male', 'female')),
  given      text,
  patronymic text,
  surname    text,
  age        text,
  birth_from integer,
  birth_to   integer,
  birth_qual text check (birth_qual is null or birth_qual in ('exact', 'calculated', 'estimated', 'about')),
  event_id   integer references event (id),
  place_id   integer references place (id),
  check (birth_from is null or birth_to is null or birth_from <= birth_to)
) strict;
insert into person_new (id, run_id, scan_id, segment_id, gender, given, patronymic, surname, age,
                        birth_from, birth_to, birth_qual, event_id, place_id)
  select e.id, e.run_id, e.scan_id,
         (select g.id from _seg g
           where g.bk = coalesce(e.box_id, (select box_id from text_line where id = e.line_id), 0)
             and g.lk = coalesce(e.line_id, 0)),
         e.gender, e.given, e.patronymic, e.surname, e.age, e.birth_from, e.birth_to, e.birth_qual,
         e.event_id, e.place_id
    from person e order by e.id;

create table event_new (
  id             integer primary key,
  run_id         integer not null references run (id),
  scan_id        integer not null references scan (id),
  segment_id     integer references segment (id),
  type           text not null check (type in ('birth', 'baptism', 'marriage', 'banns', 'divorce', 'death', 'burial', 'census', 'confession', 'residence', 'occupation', 'military', 'emigration', 'education', 'property')),
  main_person_id integer references person (id),
  year           integer,
  place_id       integer references place (id),
  number         text,
  key            text,
  source_id      integer references source (id),
  date_from      text check (date_from is null or date_from glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  date_to        text check (date_to is null or date_to glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  date_qual      text check (date_qual is null or date_qual in ('exact', 'calculated', 'estimated', 'about')),
  reg_date       text check (reg_date is null or reg_date glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
) strict;
insert into event_new (id, run_id, scan_id, segment_id, type, main_person_id, year, place_id, number,
                       key, source_id, date_from, date_to, date_qual, reg_date)
  select e.id, e.run_id, e.scan_id,
         (select g.id from _seg g
           where g.bk = coalesce(e.box_id, (select box_id from text_line where id = e.line_id), 0)
             and g.lk = coalesce(e.line_id, 0)),
         e.type, e.main_person_id, e.year, e.place_id, e.number, e.key, e.source_id, e.date_from,
         e.date_to, e.date_qual, e.reg_date
    from event e order by e.id;

create table tie_new (
  id         integer primary key,
  run_id     integer not null references run (id),
  scan_id    integer not null references scan (id),
  segment_id integer references segment (id),
  person_id  integer not null references person (id),
  other_id   integer not null references person (id),
  type       text not null check (type in ('child', 'spouse', 'godparent', 'friend', 'witness', 'officiant', 'midwife', 'informant', 'mentioned', 'kin', 'relative')),
  relation   text,
  up         integer,
  down       integer,
  event_id   integer references event (id),
  check (person_id <> other_id)
) strict;
insert into tie_new (id, run_id, scan_id, segment_id, person_id, other_id, type, relation, up, down,
                     event_id)
  select e.id, e.run_id, e.scan_id,
         (select g.id from _seg g
           where g.bk = coalesce(e.box_id, (select box_id from text_line where id = e.line_id), 0)
             and g.lk = coalesce(e.line_id, 0)),
         e.person_id, e.other_id, e.type, e.relation, e.up, e.down, e.event_id
    from tie e order by e.id;

create table name_mention_new (
  id         integer primary key,
  run_id     integer not null references run (id),
  scan_id    integer not null references scan (id),
  segment_id integer references segment (id),
  person_id  integer not null references person (id),
  kind       text not null check (kind in ('given', 'patronymic', 'surname')),
  text       text not null check (text <> '')
) strict;
insert into name_mention_new (id, run_id, scan_id, segment_id, person_id, kind, text)
  select e.id, e.run_id, e.scan_id,
         (select g.id from _seg g
           where g.bk = coalesce(e.box_id, (select box_id from text_line where id = e.line_id), 0)
             and g.lk = coalesce(e.line_id, 0)),
         e.person_id, e.kind, e.text
    from name_mention e order by e.id;

create table doubt_new (
  id          integer primary key,
  run_id      integer not null references run (id),
  scan_id     integer not null references scan (id),
  segment_id  integer references segment (id),
  element     text not null check (element in ('surname', 'given', 'patronymic', 'place')),
  person_id   integer references person (id),
  place_id    integer references place (id),
  read_text   text,
  variants    text,
  unreadable  integer not null default 0 check (unreadable in (0, 1)),
  note        text,
  resolution  text,
  status      text not null default 'open' check (status in ('open', 'confirmed', 'fixed', 'unknown')),
  check (unreadable = 0 or read_text is not null)
) strict;
insert into doubt_new (id, run_id, scan_id, segment_id, element, person_id, place_id, read_text,
                       variants, unreadable, note, resolution, status)
  select e.id, e.run_id, e.scan_id,
         (select g.id from _seg g where g.bk = e.box_id and g.lk = 0),
         e.element, e.person_id, e.place_id, e.read_text, e.variants, e.unreadable, e.note,
         e.resolution, e.status
    from doubt e order by e.id;

create table attribute_new (
  id         integer primary key,
  run_id     integer not null references run (id),
  scan_id    integer not null references scan (id),
  segment_id integer references segment (id),
  type       text not null check (type in ('religion', 'status', 'occupation', 'cause', 'author', 'pubinfo', 'address', 'note', 'url', 'parts', 'scan', 'research', 'yaml', 'nationality', 'nick', 'y_haplogroup', 'index', 'marital', 'serial', 'ext_id', 'origin')),
  person_id  integer references person (id),
  event_id   integer references event (id),
  tie_id     integer references tie (id),
  place_id   integer references place (id),
  on_scan    integer not null default 0 check (on_scan in (0, 1)),
  value      text not null check (value <> ''),
  check ((person_id is not null) + (event_id is not null) + (tie_id is not null) + (place_id is not null) + on_scan = 1)
) strict;
insert into attribute_new (id, run_id, scan_id, segment_id, type, person_id, event_id, tie_id,
                           place_id, on_scan, value)
  select e.id, e.run_id, e.scan_id,
         (select g.id from _seg g where g.bk = e.box_id and g.lk = 0),
         e.type, e.person_id, e.event_id, e.tie_id, e.place_id, e.on_scan, e.value
    from attribute e order by e.id;

drop table attribute;
drop table doubt;
drop table name_mention;
drop table tie;
drop table event;
drop table person;
drop table place;
drop table text_line;
drop table box;

alter table place_new rename to place;
alter table person_new rename to person;
alter table event_new rename to event;
alter table tie_new rename to tie;
alter table name_mention_new rename to name_mention;
alter table doubt_new rename to doubt;
alter table attribute_new rename to attribute;

create index attribute_event on attribute (event_id) where event_id is not null;
create index attribute_person on attribute (person_id) where person_id is not null;
create index event_scan_key on event (scan_id, key);
create index person_event on person (event_id);
create index person_place on person (place_id);
create unique index name_mention_id_run on name_mention (id, run_id);

create trigger name_mention_text_insert before insert on name_mention
begin
  select raise(abort, 'a name must be a full variant without «?» or «…»')
   where instr(new.text, '?') > 0 or instr(new.text, '…') > 0 or instr(new.text, '...') > 0;
end;

create trigger name_mention_text_update before update of text on name_mention
begin
  select raise(abort, 'a name must be a full variant without «?» or «…»')
   where instr(new.text, '?') > 0 or instr(new.text, '…') > 0 or instr(new.text, '...') > 0;
end;

create trigger person_name_insert before insert on person
begin
  select raise(abort, 'a name must be a full variant without «?» or «…»')
   where new.given = '' or instr(new.given, '?') > 0 or instr(new.given, '…') > 0 or instr(new.given, '...') > 0
      or new.patronymic = '' or instr(new.patronymic, '?') > 0 or instr(new.patronymic, '…') > 0 or instr(new.patronymic, '...') > 0
      or new.surname = '' or instr(new.surname, '?') > 0 or instr(new.surname, '…') > 0 or instr(new.surname, '...') > 0;
end;

create trigger person_name_update before update of given, patronymic, surname on person
begin
  select raise(abort, 'a name must be a full variant without «?» or «…»')
   where new.given = '' or instr(new.given, '?') > 0 or instr(new.given, '…') > 0 or instr(new.given, '...') > 0
      or new.patronymic = '' or instr(new.patronymic, '?') > 0 or instr(new.patronymic, '…') > 0 or instr(new.patronymic, '...') > 0
      or new.surname = '' or instr(new.surname, '?') > 0 or instr(new.surname, '…') > 0 or instr(new.surname, '...') > 0;
end;

-- The segment of an entity is in a markup of the entity's own scan.
create trigger person_segment_insert before insert on person when new.segment_id is not null
begin
  select raise(abort, 'the segment belongs to a layout of another scan')
   where (select l.scan_id from segment s join layout l on l.id = s.layout_id where s.id = new.segment_id)
         is not new.scan_id;
end;
create trigger person_segment_update before update of segment_id, scan_id on person when new.segment_id is not null
begin
  select raise(abort, 'the segment belongs to a layout of another scan')
   where (select l.scan_id from segment s join layout l on l.id = s.layout_id where s.id = new.segment_id)
         is not new.scan_id;
end;
create trigger event_segment_insert before insert on event when new.segment_id is not null
begin
  select raise(abort, 'the segment belongs to a layout of another scan')
   where (select l.scan_id from segment s join layout l on l.id = s.layout_id where s.id = new.segment_id)
         is not new.scan_id;
end;
create trigger event_segment_update before update of segment_id, scan_id on event when new.segment_id is not null
begin
  select raise(abort, 'the segment belongs to a layout of another scan')
   where (select l.scan_id from segment s join layout l on l.id = s.layout_id where s.id = new.segment_id)
         is not new.scan_id;
end;
create trigger tie_segment_insert before insert on tie when new.segment_id is not null
begin
  select raise(abort, 'the segment belongs to a layout of another scan')
   where (select l.scan_id from segment s join layout l on l.id = s.layout_id where s.id = new.segment_id)
         is not new.scan_id;
end;
create trigger tie_segment_update before update of segment_id, scan_id on tie when new.segment_id is not null
begin
  select raise(abort, 'the segment belongs to a layout of another scan')
   where (select l.scan_id from segment s join layout l on l.id = s.layout_id where s.id = new.segment_id)
         is not new.scan_id;
end;
create trigger place_segment_insert before insert on place when new.segment_id is not null
begin
  select raise(abort, 'the segment belongs to a layout of another scan')
   where (select l.scan_id from segment s join layout l on l.id = s.layout_id where s.id = new.segment_id)
         is not new.scan_id;
end;
create trigger place_segment_update before update of segment_id, scan_id on place when new.segment_id is not null
begin
  select raise(abort, 'the segment belongs to a layout of another scan')
   where (select l.scan_id from segment s join layout l on l.id = s.layout_id where s.id = new.segment_id)
         is not new.scan_id;
end;
create trigger name_mention_segment_insert before insert on name_mention when new.segment_id is not null
begin
  select raise(abort, 'the segment belongs to a layout of another scan')
   where (select l.scan_id from segment s join layout l on l.id = s.layout_id where s.id = new.segment_id)
         is not new.scan_id;
end;
create trigger name_mention_segment_update before update of segment_id, scan_id on name_mention when new.segment_id is not null
begin
  select raise(abort, 'the segment belongs to a layout of another scan')
   where (select l.scan_id from segment s join layout l on l.id = s.layout_id where s.id = new.segment_id)
         is not new.scan_id;
end;
create trigger doubt_segment_insert before insert on doubt when new.segment_id is not null
begin
  select raise(abort, 'the segment belongs to a layout of another scan')
   where (select l.scan_id from segment s join layout l on l.id = s.layout_id where s.id = new.segment_id)
         is not new.scan_id;
end;
create trigger doubt_segment_update before update of segment_id, scan_id on doubt when new.segment_id is not null
begin
  select raise(abort, 'the segment belongs to a layout of another scan')
   where (select l.scan_id from segment s join layout l on l.id = s.layout_id where s.id = new.segment_id)
         is not new.scan_id;
end;
create trigger attribute_segment_insert before insert on attribute when new.segment_id is not null
begin
  select raise(abort, 'the segment belongs to a layout of another scan')
   where (select l.scan_id from segment s join layout l on l.id = s.layout_id where s.id = new.segment_id)
         is not new.scan_id;
end;
create trigger attribute_segment_update before update of segment_id, scan_id on attribute when new.segment_id is not null
begin
  select raise(abort, 'the segment belongs to a layout of another scan')
   where (select l.scan_id from segment s join layout l on l.id = s.layout_id where s.id = new.segment_id)
         is not new.scan_id;
end;

create index person_segment on person (segment_id) where segment_id is not null;
create index event_segment on event (segment_id) where segment_id is not null;
create index name_mention_segment on name_mention (segment_id) where segment_id is not null;

-- The load tool maps layouts and segments to the well as it does persons and events.
create table ddb_map_new (
  kind     text not null check (kind in ('person', 'event', 'tie', 'place', 'citation', 'source', 'repository', 'layout', 'segment')),
  local_id integer not null,
  ddb_id   integer not null,
  primary key (kind, local_id)
) strict;
insert into ddb_map_new (kind, local_id, ddb_id) select kind, local_id, ddb_id from ddb_map;
drop table ddb_map;
alter table ddb_map_new rename to ddb_map;

drop trigger _guard_wrong;
drop table _guard;
drop table _ref;
drop table _pair;
drop table _place;
drop table _layout;
drop table _seg;
