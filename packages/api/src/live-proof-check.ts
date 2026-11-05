import {LiveService} from './live';
import {WorldService} from './world';
import {Store} from './store';
import type {Session} from './auth';
import manifest from '../../../deployments/11155111.json';
process.loadEnvFile('../../.env');
const e=process.env,store=new Store(e.DATABASE_PATH||'.data/vertigo.sqlite');
const world=new WorldService(store,{appId:e.WORLD_APP_ID!,rpId:e.WORLD_RP_ID!,signingKey:e.WORLD_RP_SIGNING_KEY!,action:e.WORLD_ACTION!,environment:e.WORLD_EXPECTED_ENVIRONMENT as 'staging'|'production',humanSalt:e.HUMAN_ID_SALT!,capacityKey:e.CAPACITY_SIGNER_PRIVATE_KEY as `0x${string}`,gate:manifest.gate as `0x${string}`,engine:manifest.squadEngine as `0x${string}`});
const live=new LiveService(manifest,e.RPC_URL!,store,world);
try{
 const sessions=store.list<Session>('session').filter(s=>s.expiresAt>Date.now()/1000 && world.status(s).verified && (world.status(s).verifiedAt??0)>Date.now()/1000-3600 && world.status(s).environment===e.WORLD_EXPECTED_ENVIRONMENT).sort((a,b)=>b.expiresAt-a.expiresAt);
 const s=sessions[0];if(!s)throw new Error('No fresh verified active wallet session.');
 const legs=[{eventId:0,yes:true}];const selection=await live.selection('mumbai',legs);
 const target=BigInt(selection.bounds.currentWad)+1000000000000000n;
 const quote=await live.quote(s,{engineId:'mumbai',legs,requestedWad:target.toString(),maxPayment:'2000000'});
 console.log(JSON.stringify({mode:'live',proofEnvironment:quote.authorizationEnvironment,wallet:s.wallet,engine:quote.engine,quoteId:quote.id,total:quote.total,rows:quote.rows,routerStaticCheck:'passed',publicTransactionSent:false},null,2));
}finally{store.close();}
