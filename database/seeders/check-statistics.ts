import 'dotenv/config';
import assert from 'node:assert/strict';
import { Sequelize, QueryTypes, Transaction } from 'sequelize';
import { resolveRange } from '../../src/modules/statistics/statistics-query.dto.js';
import { ALL_SECTIONS, statisticsSql, type Section } from '../../src/modules/statistics/statistics.sql.js';

// Read-only real PostgreSQL smoke check. No fixture changes or schema changes.
async function main(): Promise<void> {
  const url=process.env.DATABASE_URL;
  if (!url || !['development','test'].includes(process.env.NODE_ENV ?? '') || !['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname)) {
    throw new Error('Use a local development/test database.');
  }
  const db=new Sequelize(url,{dialect:'postgres',logging:false});
  try {
    await db.transaction({isolationLevel:Transaction.ISOLATION_LEVELS.REPEATABLE_READ},async transaction=>{
      await db.query('SET TRANSACTION READ ONLY',{transaction});
      await db.query("SET LOCAL statement_timeout = '5000ms'",{transaction});
      const range=resolveRange({period:'month'});
      const values:Record<string,string|number|null>={from:range.from,to:range.to,toExclusive:range.to_exclusive,asOf:range.as_of,monthFrom:range.month_from,previousFrom:range.previous_from,previousTo:range.previous_to_exclusive,today:range.today,bucket:range.bucket,limit:range.limit};
      const bindings=(sql:string)=>Object.fromEntries([...new Set([...sql.matchAll(/\$([a-zA-Z][a-zA-Z0-9]*)/g)].map(m=>m[1]!))].map(k=>[k,values[k]]));
      async function run(sections:readonly Section[]) {
        const sql=statisticsSql(sections);
        const [row]=await db.query<{data:Record<string,unknown>}>(sql,{bind:bindings(sql),type:QueryTypes.SELECT,transaction});
        assert.ok(row); return row.data;
      }
      const dashboard=await run(ALL_SECTIONS);
      for(const section of ALL_SECTIONS){
        const individual=await run([section]);
        for(const [key,value] of Object.entries(individual)) assert.deepEqual(value,dashboard[key],`Mismatch in ${key}`);
        console.log('PASS',section);
      }
      type Overview={sales_amount:string;rental_amount:string;total_amount:string;total_orders:number;fulfilled_orders:number};
      const overview=dashboard.overview as Overview;
      const [reference]=await db.query<Overview>(`SELECT
        (SELECT coalesce(sum(total_amount),0)::numeric(24,2)::text FROM orders WHERE order_type='PURCHASE' AND status IN ('DELIVERED','COMPLETED') AND fulfilled_at>=($from::date::timestamp AT TIME ZONE 'Asia/Damascus') AND fulfilled_at<($toExclusive::date::timestamp AT TIME ZONE 'Asia/Damascus') AND fulfilled_at<=$asOf::timestamptz) AS sales_amount,
        (SELECT coalesce(sum(total_amount),0)::numeric(24,2)::text FROM orders WHERE order_type='RENTAL' AND status IN ('DELIVERED','COMPLETED') AND fulfilled_at>=($from::date::timestamp AT TIME ZONE 'Asia/Damascus') AND fulfilled_at<($toExclusive::date::timestamp AT TIME ZONE 'Asia/Damascus') AND fulfilled_at<=$asOf::timestamptz) AS rental_amount,
        (SELECT count(*)::int FROM orders WHERE created_at>=($from::date::timestamp AT TIME ZONE 'Asia/Damascus') AND created_at<($toExclusive::date::timestamp AT TIME ZONE 'Asia/Damascus') AND created_at<=$asOf::timestamptz) AS total_orders`,{bind:{from:range.from,toExclusive:range.to_exclusive,asOf:range.as_of},type:QueryTypes.SELECT,transaction});
      assert.ok(reference);
      assert.equal(overview.sales_amount,reference.sales_amount);
      assert.equal(overview.rental_amount,reference.rental_amount);
      assert.equal(overview.total_orders,reference.total_orders);
      const cents=(value:string)=>BigInt(value.replace('.',''));
      assert.equal(cents(overview.total_amount),cents(overview.sales_amount)+cents(overview.rental_amount));
      const buckets=dashboard.revenue as {total_amount:string;fulfilled_orders:number}[];
      assert.equal(buckets.reduce((sum,b)=>sum+cents(b.total_amount),0n),cents(overview.total_amount));
      assert.equal(buckets.reduce((sum,b)=>sum+b.fulfilled_orders,0),overview.fulfilled_orders);
      console.log('PASS reference totals and chart reconciliation');
      if(process.argv.includes('--explain')) {
        const sql=statisticsSql(ALL_SECTIONS);
        const plan=await db.query<{'QUERY PLAN':string}>(`EXPLAIN (ANALYZE, BUFFERS) ${sql}`,{bind:bindings(sql),type:QueryTypes.SELECT,transaction});
        console.log(plan.map(row=>row['QUERY PLAN']).join('\n'));
      }
    });
  } finally { await db.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
