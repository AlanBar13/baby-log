// Converts unzipped WHO expanded percentile xlsx (dir per file) into compact LMS JSON.
import fs from 'node:fs'; import path from 'node:path';
const [src, out] = process.argv.slice(2);
const read = (d, f) => fs.readFileSync(path.join(src, d, 'xl', f), 'utf8');
const fixtures = [];
for (const d of fs.readdirSync(src)) {
  const ss = [...read(d, 'sharedStrings.xml').matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map(m => m[1]);
  const rows = [...read(d, 'worksheets/sheet1.xml').matchAll(/<row [^>]*>(.*?)<\/row>/g)].map(r =>
    [...r[1].matchAll(/<c r="([A-Z]+)\d+"( t="s")?[^>]*>(?:<v>([^<]*)<\/v>)?<\/c>/g)].map(c => c[2] ? ss[+c[3]] : Number(c[3])));
  const head = rows[0]; const body = rows.slice(1);
  const col = n => head.indexOf(n);
  if (!['Age','Day'].includes(head[0]) || col('L') < 0) throw new Error(d + ': header ' + head);
  body.forEach((r, i) => { if (r[0] !== i) throw new Error(d + ': day gap at ' + i); });
  const [ind, sex] = d.split('-');
  const name = `${ind}-${sex}`;
  const json = { source: 'https://cdn.who.int/media/docs/default-source/child-growth/child-growth-standards/indicators/' + {wfa:'weight-for-age/expanded-tables/',lhfa:'length-height-for-age/expandable-tables/',hcfa:'head-circumference-for-age/expanded-tables/'}[d.split('-')[0]] + d + '.xlsx', indicator: ind, sex, age_unit: 'day',
    L: body.map(r => r[col('L')]), M: body.map(r => r[col('M')]), S: body.map(r => r[col('S')]) };
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(json));
  for (const day of [0, 45, 180, 365, 730, 1200, 1856]) for (const p of ['P3', 'P50', 'P97'])
    fixtures.push({ table: name, day, percentile: Number(p.slice(1)), value: body[day][col(p)] });
  console.log(name, head.join(','), body.length);
}
fs.writeFileSync(path.join(out, 'who-percentile-fixtures.json'), JSON.stringify(fixtures, null, 0));
