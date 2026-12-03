#!/usr/bin/env node
// Queue background repairs; never copy private memory text to logs or read it aloud.
// Dry run by default. Usage: node scripts/refresh-board-memory-openings.cjs --apply [--board=ID]
const { createRequire } = require('node:module');
const path = require('node:path');
const requireFunctions = createRequire(path.resolve(__dirname,'../functions/package.json'));
const { initializeApp, applicationDefault } = requireFunctions('firebase-admin/app');
const { getFirestore, Timestamp, FieldPath, FieldValue } = requireFunctions('firebase-admin/firestore');
const { BOARD_MEMORY_OPENING_VERSION } = requireFunctions('./lib/board-memory-opening');
const args=process.argv.slice(2);
const unknown=args.filter(arg=>arg!=='--apply' && !arg.startsWith('--board='));
if(unknown.length) throw new Error('Supported flags: --apply, --board=ID');
initializeApp({credential:applicationDefault(),projectId:'living-atlas-7622a'});
const db=getFirestore();
const board=args.find(arg=>arg.startsWith('--board='))?.slice(8);
const apply=args.includes('--apply');
const needsRepair=row=>row && row.enabled!==false && (!row.expires_at || row.expires_at.toMillis()>Date.now())
  && (!board || row.board_id===board) && (row.encounters||[]).some(e=>e.opening?.version!==BOARD_MEMORY_OPENING_VERSION);
(async()=>{
  let cursor,scanned=0,eligible=0,queued=0,busy=0;
  do {
    let query=db.collection('board_visitor_memories').orderBy(FieldPath.documentId()).limit(100);
    if(cursor) query=query.startAfter(cursor);
    const page=await query.get();
    for(const doc of page.docs) {
      scanned++;
      if(!needsRepair(doc.data())) continue;
      eligible++;
      if(!apply) continue;
      await db.runTransaction(async tx=>{
        const current=(await tx.get(doc.ref)).data();
        if(!needsRepair(current)) return;
        if(current.opening_refresh?.lease_until?.toMillis()>Date.now()) {busy++;return;}
        tx.update(doc.ref,{opening_refresh_requested:Timestamp.now(),opening_refresh:FieldValue.delete()});
        queued++;
      });
    }
    cursor=page.size===100?page.docs.at(-1):null;
  } while(cursor);
  console.log(JSON.stringify({mode:apply?'apply':'dry-run',scanned,eligible,queued,busy}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
