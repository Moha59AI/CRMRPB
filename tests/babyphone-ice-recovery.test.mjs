import test from 'node:test';
import assert from 'node:assert/strict';
import {gatherLocalDescription,hasIceCandidates,mergeIceCandidates,IceCandidateError} from '../src/features/babyphone/ice.ts';
const base='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=mid:0\r\na=end-of-candidates\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=mid:1\r\n';
const candidate='candidate:1 1 udp 2122260223 fixture.local 12345 typ host';
const eventCandidate={candidate,sdpMid:'0',sdpMLineIndex:0};
class Fake extends EventTarget {
  iceGatheringState='new'; connectionState='new'; localDescription=null;
  constructor(mode){super();this.mode=mode;}
  async setLocalDescription(desc){
    this.localDescription=desc;this.iceGatheringState='gathering';
    setTimeout(()=>{
      if(this.mode==='event')this.dispatchEvent(Object.assign(new Event('icecandidate'),{candidate:eventCandidate}));
      if(this.mode==='sdp')this.localDescription={...desc,sdp:mergeIceCandidates(desc.sdp,[eventCandidate])};
      if(this.mode!=='timeout'){
        this.iceGatheringState='complete';this.dispatchEvent(new Event('icegatheringstatechange'));
      }
    },10);
  }
}
test('adds event candidates to the correct SDP section without duplicates or misplaced end marker',()=>{
 const sdp=mergeIceCandidates(base,[eventCandidate,eventCandidate]);
 assert.equal(sdp.split('a='+candidate).length,2);
 assert.ok(sdp.indexOf('a='+candidate)<sdp.indexOf('a=end-of-candidates'));
 assert.ok(sdp.indexOf('a='+candidate)<sdp.indexOf('m=video'));
 assert.equal(hasIceCandidates(sdp),true);
 assert.equal(mergeIceCandidates(base,[{...eventCandidate,sdpMid:'unknown'}]),base);
});
test('waits for pending candidates, even when browser SDP snapshot is stale',async()=>{
 const desc=await gatherLocalDescription(new Fake('event'),{type:'offer',sdp:base},500);
 assert.ok(hasIceCandidates(desc.sdp));
 assert.equal(desc.type,'offer');
});
test('keeps already gathered candidates from local SDP',async()=>{
 const desc=await gatherLocalDescription(new Fake('sdp'),{type:'answer',sdp:base},500);
 assert.ok(hasIceCandidates(desc.sdp));
 assert.equal(desc.sdp.split('a='+candidate).length,2);
});
test('rejects empty connection offers on completion or deadline',async()=>{
 for(const mode of ['empty','timeout'])await assert.rejects(gatherLocalDescription(new Fake(mode),{type:'offer',sdp:base},50),IceCandidateError);
});
test('remembers candidate and terminal event emitted before setLocalDescription resolves',async()=>{
 class Early extends Fake {
  async setLocalDescription(desc){
   this.localDescription=desc;this.iceGatheringState='gathering';
   this.dispatchEvent(Object.assign(new Event('icecandidate'),{candidate:eventCandidate}));
   this.dispatchEvent(Object.assign(new Event('icecandidate'),{candidate:null}));
  }
 }
 const desc=await gatherLocalDescription(new Early('empty'),{type:'offer',sdp:base},500);
 assert.ok(hasIceCandidates(desc.sdp));
});
