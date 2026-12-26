-- Перевірка канонічного полігона порівнювала число з JSON на рівність з round(x*1e6)/1e6.0. SQLite розбирає
-- деякі шестизначні дроби (0.002877 та ін.) з похибкою в останньому біті, тож правильні полігони відхилялись.
-- Так само рамка сегмента (x0,y0,x1,y1) порівнювалась на рівність з мінімумом/максимумом полігона.
-- Виправлення: порівняння з допуском 1e-9; решта умов без змін. Попередня міграція 0019 не змінюється.
drop trigger segment_polygon_insert;
drop trigger segment_polygon_update;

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
         where abs(c.value - cast(round(c.value * 1000000) as integer) / 1000000.0) > 1e-9);
  select raise(abort, 'segment frame must equal the bounds of its polygon')
   where abs(new.x0 - (select min(json_extract(value, '$[0]')) from json_each(new.polygon))) > 1e-9
      or abs(new.y0 - (select min(json_extract(value, '$[1]')) from json_each(new.polygon))) > 1e-9
      or abs(new.x1 - (select max(json_extract(value, '$[0]')) from json_each(new.polygon))) > 1e-9
      or abs(new.y1 - (select max(json_extract(value, '$[1]')) from json_each(new.polygon))) > 1e-9;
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
         where abs(c.value - cast(round(c.value * 1000000) as integer) / 1000000.0) > 1e-9);
  select raise(abort, 'segment frame must equal the bounds of its polygon')
   where abs(new.x0 - (select min(json_extract(value, '$[0]')) from json_each(new.polygon))) > 1e-9
      or abs(new.y0 - (select min(json_extract(value, '$[1]')) from json_each(new.polygon))) > 1e-9
      or abs(new.x1 - (select max(json_extract(value, '$[0]')) from json_each(new.polygon))) > 1e-9
      or abs(new.y1 - (select max(json_extract(value, '$[1]')) from json_each(new.polygon))) > 1e-9;
end;
