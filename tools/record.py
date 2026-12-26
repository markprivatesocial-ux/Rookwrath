"""Records every coach's lines in the voices kept in tools/cast. Needs an NVIDIA graphics card, and once:
     pip install qwen-tts soundfile   (plus a CUDA build of torch)
   Then, in this folder:  node lines.js > lines.json   python record.py lines.json takes   node pack.mjs takes
   Models: Qwen3-TTS (Apache 2.0) speaks, Whisper (MIT) checks the words, WavLM checks it's the same voice. The voices are invented, not copies of real people."""
import sys, os, re, json, time, difflib, gc, pickle, torch, numpy as np, soundfile as sf
from qwen_tts import Qwen3TTSModel
from transformers import pipeline, AutoFeatureExtractor, WavLMForXVector
import torchaudio

SR, HERE = 24000, os.path.dirname(os.path.abspath(__file__))
jobs, out = json.load(open(sys.argv[1], encoding='utf-8')), sys.argv[2]; os.makedirs(out, exist_ok=True)
CAST = json.load(open(HERE + '/cast/cast.json', encoding='utf-8'))
clip = lambda who, k: sf.read(f'{HERE}/cast/{who}.wav', dtype='float32')[0][slice(*CAST[who]['at'][k])]
gap = np.zeros(int(SR * .35), dtype='float32')
log = lambda *a: print(*a, flush=True); t0 = time.time()

ONES = 'zero one two three four five six seven eight nine'.split()
def plain(s):
    s = s.lower().replace('fifty', '50').replace('fifteen hundred', '1500').replace('twenty', '20').replace('eighty', '80').replace('thirty', '30').replace('fourteen seventy-five', '1475').replace('a hundred and 50', '150').replace('a hundred', '100').replace('one hundred', '100')
    return re.sub('[^a-z0-9]', '', re.sub(r'(?<!\d)(\d)(?!\d)', lambda m: ONES[int(m[1])], s))
def pause(w):  # longest silence inside the line, in seconds
    n = 480; r = np.sqrt(np.mean(w[:len(w) // n * n].reshape(-1, n) ** 2, axis=1)); loud = np.where(r > .02 * max(.05, r.max() * 2))[0]
    return 0 if len(loud) < 2 else float(np.diff(loud).max() * n / SR)

ear = pipeline('automatic-speech-recognition', model='openai/whisper-large-v3-turbo', device='cuda:0', dtype=torch.float16)
SV = 'microsoft/wavlm-base-plus-sv'; fx = AutoFeatureExtractor.from_pretrained(SV); sv = WavLMForXVector.from_pretrained(SV).to('cuda:0').eval()
def print_of(w):
    w = torchaudio.functional.resample(torch.tensor(w).float(), SR, 16000).numpy()
    if len(w) < 48000: w = np.tile(w, int(np.ceil(48000 / max(1, len(w)))))  # short clips are repeated so there's enough to go on
    with torch.no_grad(): v = sv(**{k: x.to('cuda:0') for k, x in fx(w, sampling_rate=16000, return_tensors='pt').items()}).embeddings[0].float()
    return v / v.norm()
home = {}; low = {}
for who, c in CAST.items():
    P = {k: print_of(clip(who, k)) for k in c['says']}; m = sum(P.values()); home[who] = m / m.norm(); low[who] = min(.9, min(float(p @ home[who]) for p in P.values()))
log('picked clips, likeness to their own average:', {w: round(v, 2) for w, v in low.items()}); log('between coaches:', {a + '-' + b: round(float(home[a] @ home[b]), 2) for a in home for b in home if a < b})

todo = []; done = {}
for who, L in jobs.items():
    os.makedirs(f'{out}/{who}', exist_ok=True)
    for j in L:
        k = next((k for k, s in CAST[who]['says'].items() if s == j['text']), None)
        if k: sf.write(f"{out}/{who}/{j['key']}.wav", clip(who, k), SR)  # the very clip that was chosen
        else: todo.append({**j, 'who': who})
log(len(todo), 'lines to record')
def judge(L, wavs, src):
    heard = ear([{'raw': w.astype('float32'), 'sampling_rate': SR} for w in wavs], batch_size=16, generate_kwargs={'language': 'english'})
    for j, w, h in zip(L, wavs, heard):
        words = difflib.SequenceMatcher(None, plain(j['say']), plain(h['text']), autojunk=False).ratio(); v = print_of(w); like = float(v @ home[j['who']]); mine = like > max(float(v @ home[o]) for o in home if o != j['who']); rate = len(j['say']) / max(.1, len(w) / SR)
        ok = words >= (.94 if len(j['say']) > 40 else .84) and 4 < rate < 27 and pause(w) < 1.4 and mine and like >= low[j['who']] - .04
        done.setdefault((j['who'], j['key']), []).append({'ok': ok, 'words': words, 'like': like, 'rate': rate, 'heard': h['text'], 'src': src, 'w': w, 'score': like + (.05 if src == 'acted' else 0) + (0 if ok else words * 2 - 4)})
def batches(L):  # up to 24 short lines or about 1400 letters at once
    B = [[]]
    for j in sorted(L, key=lambda j: len(j['say'])):
        if len(B[-1]) == 24 or (len(B[-1]) + 1) * len(j['say']) > 1400: B.append([])
        B[-1].append(j)
    return [b for b in B if b]
cap = lambda B: int(max(len(j['say']) for j in B) / 9 * 12.5) + 50  # stops a take that rambles on
def keep(): torch.cuda.empty_cache(); pickle.dump(done, open(out + '/progress.pkl', 'wb'))
if os.path.exists(out + '/progress.pkl'): done = pickle.load(open(out + '/progress.pkl', 'rb')); log('carrying on from', sum(map(len, done.values())), 'takes')
def good(j): return sum(c['ok'] for c in done.get((j['who'], j['key']), []))

# Short, emotional lines are acted from the description first, then matched to the coach's own voice.
act = [j for j in todo if j['mood'] != 'teach']; fresh = not done
if fresh: dsg = Qwen3TTSModel.from_pretrained('Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign', device_map='cuda:0', dtype=torch.bfloat16, attn_implementation='sdpa')
for r in range(5 if fresh else 0):
    for B in batches(act):
        torch.manual_seed(900 + r); ws, _ = dsg.generate_voice_design(text=[j['say'] for j in B], language=['English'] * len(B), instruct=[CAST[j['who']]['is'] + ' ' + CAST[j['who']]['mood'][j['mood']] for j in B], max_new_tokens=cap(B)); judge(B, ws, 'acted'); torch.cuda.empty_cache()
dsg = None; gc.collect(); keep(); log('acted lines done', round(time.time() - t0), 's')
base = Qwen3TTSModel.from_pretrained('Qwen/Qwen3-TTS-12Hz-1.7B-Base', device_map='cuda:0', dtype=torch.bfloat16, attn_implementation='sdpa')
tok = base.model.speech_tokenizer; whole = tok.decode
tok.decode = lambda L: ([w for e in L for w in whole([e])[0]], SR)  # one line at a time, or long batches outgrow the card's memory
REF = {}
for who, c in CAST.items():
    for mood, order in {'hello': ['teach', 'hello'], 'yes': ['hello', 'yes'], 'no': ['teach', 'no'], 'teach': ['hello', 'teach']}.items():
        REF[who, mood] = base.create_voice_clone_prompt(ref_audio=(np.concatenate([clip(who, order[0]), gap, clip(who, order[1])]), SR), ref_text=' '.join(c['says'][k] for k in order))[0]
for r in range(6):
    L = [j for j in todo if good(j) < 2] if r < 4 else [j for j in todo if not good(j)]
    if r < 2: L = todo if r == 0 else [j for j in todo if good(j) < 3]
    if not L: break
    for i, B in enumerate(batches(L)):
        torch.manual_seed(100 * r + i); ws, _ = base.generate_voice_clone(text=[j['say'] for j in B], language=['English'] * len(B), voice_clone_prompt=[REF[j['who'], j['mood']] for j in B], max_new_tokens=cap(B)); judge(B, ws, 'cloned'); keep(); log('  batch', i + 1, len(B), 'lines', round(time.time() - t0), 's', round(torch.cuda.max_memory_allocated() / 1e9, 1), 'GB')
    log('round', r + 1, len(L), 'lines,', sum(not good(j) for j in todo), 'without a good take,', round(time.time() - t0), 's')
bad = 0; like = {}
for j in todo:
    c = max(done[j['who'], j['key']], key=lambda c: c['score']); sf.write(f"{out}/{j['who']}/{j['key']}.wav", c['w'], SR); like.setdefault(j['who'], []).append(c['like'])
    if not c['ok']: bad += 1; log('CHECK', j['who'], round(c['words'], 2), round(c['like'], 2), round(c['rate'], 1), round(pause(c['w']), 1), '|', j['say'], '| heard:', c['heard'])
log('finished', len(todo), 'lines,', bad, 'to check,', round(time.time() - t0), 's', {w: (round(min(v), 2), round(sum(v) / len(v), 2)) for w, v in like.items()}, 'acted kept:', sum(max(done[j['who'], j['key']], key=lambda c: c['score'])['src'] == 'acted' for j in act), 'of', len(act))
