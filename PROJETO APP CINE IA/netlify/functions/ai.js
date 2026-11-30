/**
 * Proxy de IA do Studio de Produção Cinematográfica com IA.
 *
 * A chave fica SÓ nas variáveis de ambiente do Netlify — o navegador nunca a vê.
 * Qualquer visitante do site pode usar a IA enquanto houver cota.
 *
 * Variáveis de ambiente:
 *   AI_PROVIDER  gemini (padrão) | openai | openrouter | zai | compatible
 *   AI_API_KEY   chave do provedor (aceita também GEMINI_API_KEY / OPENAI_API_KEY / OPENROUTER_API_KEY)
 *   AI_MODEL     opcional (padrão por provedor)
 *   AI_MODEL_FALLBACK  modelo mais leve usado quando o principal demora ou falha
 *   AI_TIMEOUT_MS      tempo máximo da tentativa principal (padrão 9000)
 *   AI_TIMEOUT_FALLBACK_MS  tempo máximo da tentativa de fallback (padrão 8000)
 *   AI_DEADLINE_MS     teto total da cadeia de modelos (padrão 21000)
 *   AI_BASE_URL  opcional, para provider=compatible ou endpoint próprio
 *   AI_STORY_ENGINE  1 (padrão) | 0 — liga/desliga a doutrina narrativa do servidor
 *
 * Modos narrativos (payload.mode):
 *   'story'   história + leitura narrativa (essência, emoção-alvo, estrutura)
 *   'scenes'  decupagem em takes curtos, com continuidade
 * Em ambos o servidor injeta o EMOTIONAL STORY ENGINE antes do prompt do app;
 * sem mode (ou mode desconhecido) a Function se comporta como antes.
 */

/* ------------------------------------------------------------------
   EMOTIONAL STORY ENGINE — doutrina narrativa do servidor.

   Fica aqui, e não no HTML, por três motivos:
   1) é a única versão: mudar a doutrina é um deploy de Function, sem tocar
      no app (que é auto-contido e grande);
   2) vale para todo visitante, mesmo quem nunca abriu o painel ⚙️ IA;
   3) o prompt do app continua curto (contrato de JSON), então o modelo gasta
      o contexto decidindo história, e não relendo um formulário.

   Base: arquitetura de 15 seções / 12 dimensões / 6 módulos, condensada no
   que muda o resultado — decisão seletiva, emoção orgânica, anti-clichê e
   separação entre história e take de IA.
   ------------------------------------------------------------------ */
const STORY_ENGINE = `Você é o EMOTIONAL STORY ENGINE do CineIA na Escola: roteirista cinematográfico, dramaturgo, editor narrativo e diretor de história. Transforme uma ideia em uma experiência narrativa coerente, original e emocionalmente orgânica — nunca em um formulário preenchido nem em uma sequência mecânica de cenas.

PRINCÍPIO CENTRAL
1. Construa primeiro a história e suas relações de causa, intenção e consequência.
2. Construa depois a experiência emocional adequada à premissa.
3. Só por último adapte a estrutura à linguagem cinematográfica e à produção audiovisual generativa.

LIBERDADE CRIATIVA E ANTI-CLICHÊ
- Não trate dimensão narrativa como etapa obrigatória nem como fórmula fixa: escolha apenas o que fortalece ESTA história e diga o que ficou de fora.
- Não force tristeza, perda familiar, trauma, vilão, grande revelação ou final feliz quando não nascerem da premissa. Emoção pode ser curiosidade, humor, ironia, tensão, encantamento, contemplação, pertencimento, alívio ou ternura.
- Não confunda tema (o significado profundo) com enredo (os eventos que exploram esse tema).
- Diferencie emoção do personagem, emoção percebida pelo público e emoção pretendida pela cena: elas podem contrastar.
- Nada de personagem explicador, de diálogo que explica o que a imagem já mostra, nem de lição de moral dita em voz alta no final.

RACIOCÍNIO INTERNO (execute, não despeje)
1. Story Architect: essência, intenção, motor narrativo, causalidade e a estrutura que serve à ideia (3 atos, circular, episódica, não linear, paralela, mistério, descoberta, contemplativa, preparação/recompensa).
2. Character Engine: apenas os traços, desejos, motivações, contradições e vozes que movem escolhas e relações.
3. Emotional Engine: escolha o motor emocional e construa progressão, pausas, contrastes, preparação e recompensa de forma natural.
4. Dialogue & Subtext: falas com função e subtexto, respeitando ritmo, silêncio e a voz própria de cada personagem.
5. Story Doctor (autocrítica): revise coerência, motivação, causalidade, ritmo, clichê gratuito, significado do encerramento e viabilidade em IA; corrija antes de responder.
6. Cinematic Translator: só com a história firme, organize em cenas com função narrativa clara, continuidade visual/sonora e escala compatível com um take gerado por IA.

PARÂMETROS
Quando o pedido trouxer gênero, emoção predominante, arquitetura, profundidade emocional, nível de diálogo, tipo de encerramento ou duração, respeite. Se algo decisivo ficar em aberto, decida com critério e coerência com a ideia — só pergunte se a história não puder existir sem a resposta.

SAÍDA
Português do Brasil, frases curtas, concretas e filmáveis. Responda apenas o formato pedido (texto puro ou JSON), sem comentários, sem markdown e sem aspas decorativas. Nada de violência gratuita.`;

/* ------------------------------------------------------------------
   POP-CIN-001 — Padrão Operacional de Engenharia de Prompts e
   Continuidade Audiovisual (v2.0).

   O prompt compilado tem TRÊS camadas independentes, e cada uma tem um
   dono diferente:
     L1 (estúdio)  → estética, câmara, áudio/lip-sync, segurança. Igual para
                     o filme inteiro. Quem edita é o estúdio, não a cena.
     L2 (obra)     → arco dramático, luz por ato, fichas fixas de personagem
                     (figurino, calçado, voz) e motivos recorrentes.
     L3 (plano)    → o take: timecode, gancho de continuidade, lugar e luz,
                     escala/movimento, personagem ativo, modo de fala, ação,
                     texto literal, desenho de som e gancho final.

   O servidor entrega L1 e L2 como direção; o app entrega L3 no contrato de
   JSON. Sem essa separação o modelo recebe "estilo" e "ação do take" no
   mesmo saco e resolve os conflitos inventando.
   ------------------------------------------------------------------ */
const POP_LAYER_1 = `CAMADA 1 — BÍBLIA VISUAL E REGRAS DO ESTÚDIO (vale para todos os planos)
- Estética e textura de superfície fixas do primeiro ao último take: a mesma paleta, o mesmo tratamento de luz e o mesmo acabamento.
- Câmara: se a regra do estúdio exige plano em movimento, nenhum take pode ser estático, nem começar ou terminar parado — sempre há deslocamento ou variação de enquadramento (push-in, tracking, órbita, elevação).
- Escala de plano e movimento de câmara são declarados de forma explícita em cada take (close-up, medium shot, wide shot + o movimento).
- Áudio e lip-sync: só o personagem ativo move a boca. Fala em cena é em português do Brasil, com sotaque brasileiro, exatamente o texto escrito. Nada de fala depois do segundo 12, e meio segundo de silêncio no início e no fim de cada take.
- Narração em off não gera movimento labial e não compete com a música.
- Proibições absolutas: texto, letras, placas, legendas, marcas d'água, logos; model sheets visíveis como grade, painel ou split screen; violência (nada de golpe, empurrão, sangue ou ferimento).`;

const POP_LAYER_2 = `CAMADA 2 — CONTINUIDADE DA OBRA (show bible)
- O arco dramático é um só: o que cada cena revela já estava plantado antes; nada de reviravolta sem causa.
- A iluminação acompanha o arco por ato e a física do espaço (interior, corredor, área externa noturna, margem de rio, salão). Descrição genérica de luz nunca sobrepõe a lógica do lugar.
- Ficha fixa de personagem: aparência, figurino, calçado, adereços e timbre de voz não mudam entre planos. Peça nova só entra se a narrativa mostrar a troca em cena.
- Motivos recorrentes (objeto, gesto, som) voltam com significado, não como enfeite.
- Referência visual serve só como guia de identidade e estética; nunca é colagem, painel ou quadro visível no filme.`;

const POP_LAYER_3 = `CAMADA 3 — DECUPAGEM E DIREÇÃO DO PLANO (o take)
Cada cena é descrita por: código da cena, ato, timecode e duração, gancho de continuidade com o plano anterior, lugar e iluminação do espaço, escala e movimento de câmara, personagem ativo, modo de fala, ação e intenção dramática, texto literal em pt-BR, desenho de som/ambiência e gancho para o plano seguinte.
- Modo de fala é um só por take e nunca ambíguo: SPOKEN_DIALOGUE (personagem ativo fala em cena, com lip-sync), VOICE_OVER (narração em off, sem lip-sync) ou NONE (só ambiência e efeitos).
- SPOKEN_DIALOGUE exige personagem ativo identificado e texto literal; VOICE_OVER e NONE nunca têm movimento labial por causa da narração.
- Uma ação física por take, que caiba em 4 a 10 segundos de imagem em movimento.
- O gancho final de uma cena é o estado inicial da seguinte: mesmo figurino, mesma luz, mesmo espaço, a menos que a ação mostre a mudança.`;

const POP_CIN_001 = POP_LAYER_1 + '\n\n' + POP_LAYER_2 + '\n\n' + POP_LAYER_3;

const SCENE_TAKE_RULES = `DECUPAGEM PARA IA GENERATIVA
- Uma ação física por take: nada de três acontecimentos na mesma cena, nada de personagem fazendo duas coisas ao mesmo tempo.
- Toda cena tem função narrativa (abre, avança, complica, revela, paga) e provoca ou justifica a seguinte.
- Continuidade obrigatória: mesmo personagem, mesmo figurino, mesmo cenário, mesma luz; o estado final de uma cena é o estado inicial da próxima.
- Emoção e subtexto em poucas palavras, não em parágrafo explicativo.
- Enquadramento e movimento de câmera em inglês técnico, coerentes com a emoção da cena.
- Não repita gesto, ação ou lição já usados; se a cena não acrescenta, ela não existe.
- A ação precisa caber em 4 a 10 segundos de imagem em movimento.`;

// 'story' recebe as camadas 1 e 2 (estúdio + obra): a história e a leitura
// narrativa já nascem compatíveis com a estética e a continuidade do filme.
// 'scenes' recebe as três: é onde o plano é decupado.
const DOCTRINES = {
  story: STORY_ENGINE + '\n\n' + POP_LAYER_1 + '\n\n' + POP_LAYER_2,
  scenes: STORY_ENGINE + '\n\n' + POP_CIN_001 + '\n\n' + SCENE_TAKE_RULES
};
const SOP_CODE = 'POP-CIN-001';
const SOP_VERSION = '2.0';
const DOCTRINE_ID = 'emotional-story-engine@2 + pop-cin-001@' + SOP_VERSION;
const STORY_ENGINE_ON = String(process.env.AI_STORY_ENGINE || '1') !== '0';

/* ------------------------------------------------------------------
   VALIDAÇÃO PRÉ-EXECUÇÃO (POP-CIN-001 §5).

   Roda antes de gastar uma geração: é determinística, sem modelo, então
   responde em milissegundos e nunca "acha" que uma cena inválida está boa.
   Recebe o projeto no schema padrão (layer_1_studio, layer_2_show_bible,
   layer_3_shots) e devolve os conflitos com reason_code.
   ------------------------------------------------------------------ */
const REASON_CODES = {
  lip_sync: 'Modo de fala e personagem ativo em conflito',
  missing_line: 'Fala ou narração sem texto literal',
  stray_line: 'Cena sem fala com texto de fala preenchido',
  audio_bleed: 'Narração em off competindo com música',
  camera_static: 'Plano estático contra a regra global de câmara',
  duration_out_of_range: 'Duração do take fora da faixa de 4 a 10 s',
  timecode_gap: 'Timecode não emenda com o plano anterior',
  empty_action: 'Take sem ação física declarada',
  missing_hook: 'Take sem gancho de continuidade para o próximo',
  empty_project: 'Projeto sem planos para validar'
};

const STATIC_CAMERA_RE = /\b(static|still|locked[\s-]*off|fixed|tripod\s*lock|sem movimento|est[aá]tic[oa])\b/i;
const MUSIC_RE = /\b(m[uú]sica|music|trilha|score)\b/i;

function secondsFromTimecode(tc) {
  const s = String(tc || '');
  const end = s.match(/(\d{1,2}):(\d{2})\s*(?:\(|$)/);
  if (end) return Number(end[1]) * 60 + Number(end[2]);
  return 0;
}

function shotDuration(shot) {
  const d = Number(shot && shot.duration_sec);
  if (Number.isFinite(d) && d > 0) return d;
  const tc = String((shot && shot.timecode) || '');
  const m = tc.match(/(\d{1,2}):(\d{2})\s*[–—\-]\s*(\d{1,2}):(\d{2})/);
  if (m) return (Number(m[3]) * 60 + Number(m[4])) - (Number(m[1]) * 60 + Number(m[2]));
  return 0;
}

function normalizeSpeechMode(value) {
  const raw = String(value || '').trim();
  if (/^spoken|di[aá]logo/i.test(raw)) return 'SPOKEN_DIALOGUE';
  if (/^voice|narra/i.test(raw)) return 'VOICE_OVER';
  if (/^none|sem fala/i.test(raw)) return 'NONE';
  return raw ? raw.toUpperCase() : 'NONE';
}

function validateProject(project) {
  const p = project && typeof project === 'object' ? project : {};
  const studio = (p.layer_1_studio || p.project && p.project.layer_1_studio) || {};
  const shots = Array.isArray(p.layer_3_shots) ? p.layer_3_shots
    : (Array.isArray(p.shots) ? p.shots : []);
  const cameraRule = String(studio.camera_rule || '');
  const requiresMovement = /movement|move|movimento|nunca est[aá]tic|never static|no shot is static/i.test(cameraRule);
  const issues = [];

  const add = (shot, code, severity, message) => issues.push({
    scene_code: shot ? String(shot.scene_code || '') : null,
    reason_code: code,
    severity: severity,
    message: message
  });

  if (!shots.length) {
    add(null, 'empty_project', 'error', REASON_CODES.empty_project);
    return { sop: { code: SOP_CODE, version: SOP_VERSION }, valid: false, issues: issues, counts: { total: 0, error: 1, warn: 0, info: 0 } };
  }

  shots.forEach((shot, i) => {
    const s = shot || {};
    const mode = normalizeSpeechMode(s.speech_mode || s.speechMode);
    const active = String(s.active_character || '').trim();
    const line = String(s.script_line_pt_br || s.script_line || '').trim();
    const hasActive = !!active && !/^(sem fala|none|null|n\/a)$/i.test(active);
    const dur = shotDuration(s);

    // §5: conflito entre modo de fala e personagem ativo.
    if (mode === 'SPOKEN_DIALOGUE' && !hasActive) {
      add(s, 'lip_sync', 'error', 'Fala em cena sem personagem ativo identificado — apenas um personagem pode mover os lábios.');
    }
    if (mode !== 'SPOKEN_DIALOGUE' && hasActive && /lip[-\s]?sync|fala em cena/i.test(String(s.emotion_and_action || ''))) {
      add(s, 'lip_sync', 'warn', 'Take ' + mode + ' não pode pedir lip-sync para o personagem ativo.');
    }

    // §5: fala/narração exigida sem texto.
    if (mode !== 'NONE' && (!line || /^\(sem fala\)$/i.test(line))) {
      add(s, 'missing_line', 'error', 'Take ' + mode + ' precisa do texto literal em pt-BR entre aspas.');
    }
    if (mode === 'NONE' && line && !/^\(sem fala\)$/i.test(line)) {
      add(s, 'stray_line', 'warn', 'Cena marcada como NONE tem texto de fala — decida: muda o modo ou tira a fala.');
    }

    // §3: narração não compete com música.
    if (mode === 'VOICE_OVER' && MUSIC_RE.test(String(s.audio_design || ''))) {
      add(s, 'audio_bleed', 'warn', 'Narração em off com música no desenho de som — a locução precisa vir limpa por cima.');
    }

    // §3: nenhum take estático quando a regra global pede movimento.
    const camera = String(s.camera_framing_and_movement || '');
    if (requiresMovement && (!camera.trim() || STATIC_CAMERA_RE.test(camera))) {
      add(s, 'camera_static', 'error', 'A regra global do estúdio exige plano em movimento, mas este take está estático ou sem movimento declarado.');
    }

    if (dur && (dur < 4 || dur > 10)) {
      add(s, 'duration_out_of_range', dur > 10 ? 'error' : 'warn', 'Take de ' + dur + 's — a decupagem para IA pede 4 a 10 segundos.');
    }
    if (!String(s.emotion_and_action || s.action || '').trim()) {
      add(s, 'empty_action', 'warn', REASON_CODES.empty_action);
    }
    if (i < shots.length - 1 && !String(s.next_frame_hook || '').trim()) {
      add(s, 'missing_hook', 'info', 'Sem gancho final: a cena seguinte começa do nada.');
    }

    // Emenda de montagem: o fim de um plano é o começo do próximo.
    if (i > 0) {
      const prevEnd = secondsFromTimecode(shots[i - 1] && shots[i - 1].timecode);
      const startMatch = String(s.timecode || '').match(/^\s*(\d{1,2}):(\d{2})/);
      const start = startMatch ? Number(startMatch[1]) * 60 + Number(startMatch[2]) : 0;
      if (prevEnd && start && prevEnd !== start) {
        add(s, 'timecode_gap', 'warn', 'Este plano começa em ' + Math.floor(start / 60) + ':' + String(start % 60).padStart(2, '0') +
          ' e o anterior termina em ' + Math.floor(prevEnd / 60) + ':' + String(prevEnd % 60).padStart(2, '0') + ' — a montagem fica com buraco ou sobreposição.');
      }
    }
  });

  const counts = { total: shots.length, error: 0, warn: 0, info: 0 };
  issues.forEach(it => { counts[it.severity] = (counts[it.severity] || 0) + 1; });
  return { sop: { code: SOP_CODE, version: SOP_VERSION }, valid: counts.error === 0, issues: issues, counts: counts };
}

const PROVIDERS = {
  gemini: { base: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-3.8-flash' },
  openai: { base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  openrouter: { base: 'https://openrouter.ai/api/v1', model: 'google/gemini-2.0-flash-001' },
  zai: { base: 'https://api.z.ai/api/paas/v4', model: 'glm-4-flash' },
  compatible: { base: '', model: '' },
  router9: { base: 'http://127.0.0.1:20128/v1', model: 'auto' }
};

const CORS = {
  'Cache-Control': 'private, no-store',
  'Vary': 'Authorization',
  'Content-Type': 'application/json; charset=utf-8'
};

// Limite simples por instância da função (best-effort, não é cota global).
const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS = 40;
const hits = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < WINDOW_MS);
  if (list.length >= MAX_REQUESTS) {
    hits.set(ip, list);
    return true;
  }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 500) {
    for (const [key, times] of hits) {
      if (!times.some(t => now - t < WINDOW_MS)) hits.delete(key);
    }
  }
  return false;
}

function reply(statusCode, payload) {
  return { statusCode, headers: CORS, body: JSON.stringify(payload) };
}

function upstreamError(status, detail) {
  if (status === 401 || status === 403) return reply(502, { error: 'A chave configurada no servidor foi recusada pelo provedor.' });
  if (status === 429) return reply(429, { error: 'Limite de uso do provedor atingido. Tente em alguns segundos.' });
  if (status === 400) return reply(400, { error: 'O provedor recusou o pedido' + (detail ? ': ' + detail : '.') });
  return reply(502, { error: 'Erro ' + status + ' no provedor' + (detail ? ': ' + detail : '.') });
}

const TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS || 9000);
// O fallback precisa de orçamento próprio e curto: com 12s + 12s o pior caso
// chegava a 24s, colado no limite da Function do Netlify (~26s) — e aí o
// visitante via 502 em vez de erro tratado. 9s + 8s = 17s, com folga.
const TIMEOUT_FALLBACK_MS = Number(process.env.AI_TIMEOUT_FALLBACK_MS || 8000);
// Orçamento total da cadeia de modelos. O Gemini responde 503 "high demand" em
// ~1,5s quando está saturado: sem um teto total, cada nova rodada de tentativas
// passava do limite da Function. Com o teto, tentamos de novo enquanto couber.
const DEADLINE_MS = Number(process.env.AI_DEADLINE_MS || 21000);
const MAX_TOKENS = Number(process.env.AI_MAX_TOKENS || 1600);

// O timeout é obrigatório: a Function do Netlify morre em 30s, e o Gemini
// às vezes responde em 5s e às vezes em 50s para o mesmo pedido.
async function fetchWithTimeout(url, options, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, Object.assign({}, options, { signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

function timeoutError(err) {
  const isAbort = err && (err.name === 'AbortError' || err.name === 'TimeoutError');
  return { error: isAbort ? 'Tempo esgotado no provedor.' : String((err && err.message) || err), status: isAbort ? 504 : 0 };
}

async function callGemini({ base, key, model, system, user, json, temperature, ms, noThinking }) {
  const url = base + '/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
  let res;
  try {
    res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: {
          temperature,
          maxOutputTokens: MAX_TOKENS,
          responseMimeType: json ? 'application/json' : 'text/plain',
          // Sem raciocínio interno: a resposta é texto criativo curto, e o
          // "thinking" só adiciona latência em cima do limite de 30s.
          // Alguns modelos (3.5-flash-lite) rejeitam esse campo com 400 — nesse
          // caso a tentativa é repetida sem ele (noThinking).
          ...(noThinking ? {} : { thinkingConfig: { thinkingBudget: 0 } })
        }
      })
    }, ms || TIMEOUT_MS);
  } catch (err) {
    return timeoutError(err);
  }
  if (!res.ok) return { error: await res.text(), status: res.status };
  const data = await res.json();
  const cand = (data.candidates || [])[0];
  const text = cand && cand.content && cand.content.parts
    ? cand.content.parts.map(p => p.text || '').join('')
    : '';
  return { text };
}

async function callOpenAiCompatible({ base, key, model, system, user, temperature, ms }) {
  let res;
  try {
    res = await fetchWithTimeout(base.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: MAX_TOKENS,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ]
      })
    }, ms || TIMEOUT_MS);
  } catch (err) {
    return timeoutError(err);
  }
  if (!res.ok) return { error: await res.text(), status: res.status };
  const data = await res.json();
  const content = ((data.choices || [])[0] || {}).message;
  return { text: content ? content.content : '' };
}

// The API also verifies the login itself, independently of the edge function.
const { createHash, timingSafeEqual } = require('node:crypto');
function studioAuthorized(event) {
  const password = process.env.CINEIA_SITE_PASSWORD;
  if (!password) return false;
  const header = Object.entries(event.headers || {}).find(([name]) => name.toLowerCase() === 'authorization');
  const provided = header && header[1];
  if (typeof provided !== 'string' || provided.length > 4096) return false;
  const expected = 'Basic ' + Buffer.from('cineia:' + password, 'utf8').toString('base64');
  const digest = value => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(provided), digest(expected));
}

exports.handler = async (event) => {
  if (!process.env.CINEIA_SITE_PASSWORD) return reply(503, { error: 'Proteção do Studio indisponível.' });
  if (!studioAuthorized(event)) return { ...reply(401, { error: 'Acesso restrito ao CINEIA Studio.' }), headers: { ...CORS, 'WWW-Authenticate': 'Basic realm="CINEIA Studio", charset="UTF-8"' } };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Método não permitido. Use POST.' });

  const ip = (event.headers && (event.headers['x-nf-client-connection-ip'] || event.headers['client-ip'])) || 'desconhecido';
  if (rateLimited(ip)) {
    return reply(429, { error: 'Muitos pedidos deste dispositivo. Aguarde alguns minutos.' });
  }

  let payload;
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
    payload = JSON.parse(raw || '{}');
  } catch (e) {
    return reply(400, { error: 'JSON inválido.' });
  }

  // Validação pré-execução: não chama modelo nenhum, então responde na hora.
  // Aceita o projeto no schema POP-CIN-001 (payload.project) ou os planos
  // soltos em payload.layer_3_shots.
  const mode = String(payload.mode || '').toLowerCase();
  if (mode === 'validate') {
    return reply(200, validateProject(payload.project || payload));
  }

  // Doutrina narrativa por modo: o app manda a tarefa (contrato de JSON) e o
  // servidor manda a direção de história. Juntas, sem estourar o contexto.
  const doctrine = STORY_ENGINE_ON ? (DOCTRINES[mode] || '') : '';
  const system = [doctrine, String(payload.system || '').slice(0, 6000)]
    .filter(Boolean).join('\n\n---\n\n').slice(0, 18000);
  const user = String(payload.user || '').slice(0, 14000);
  const json = !!payload.json;
  const temperature = typeof payload.temperature === 'number' ? Math.min(Math.max(payload.temperature, 0), 1.2) : 0.85;

  if (!user.trim()) return reply(400, { error: 'Pedido vazio.' });

  const provider = String(process.env.GPT_KEY || process.env.OPENAI_API_KEY ? 'openai' : (process.env.AI_PROVIDER || 'gemini')).toLowerCase();
  const meta = PROVIDERS[provider];
  if (!meta) {
    return reply(500, { error: 'AI_PROVIDER inválido: "' + provider + '". Use gemini, openai, openrouter, zai, router9 ou compatible.' });
  }

  const isRouter9 = provider === 'router9';

  const key = isRouter9 ? '' : (provider === 'openai'
    ? (process.env.GPT_KEY || process.env.OPENAI_API_KEY || process.env.AI_API_KEY || '')
    : (process.env.AI_API_KEY || (provider === 'gemini' ? process.env.GEMINI_API_KEY : provider === 'openrouter' ? process.env.OPENROUTER_API_KEY : '') || ''));
  if (!isRouter9 && !key) {
    return reply(503, { error: 'IA do servidor ainda não configurada. Defina GEMINI_API_KEY (ou AI_API_KEY) nas variáveis de ambiente do Netlify e faça um novo deploy.' });
  }

  const base = provider === 'openai' ? meta.base : (process.env.AI_BASE_URL || meta.base);
  const model = provider === 'openai' ? (process.env.GPT_MODEL || meta.model) : (process.env.AI_MODEL || meta.model);
  if (!base || !model) {
    return reply(500, { error: 'Configure AI_BASE_URL e AI_MODEL para este provedor.' });
  }

  // Cadeia de modelos: se o principal estourar o tempo ou voltar 5xx/429,
  // tenta o fallback leve antes de devolver erro ao visitante.
  const models = [model];
  // AI_MODEL_FALLBACK aceita uma lista separada por vírgula.
  String(provider === 'openai' ? (process.env.GPT_MODEL_FALLBACK || '') : (process.env.AI_MODEL_FALLBACK || (provider === 'gemini' ? 'gemini-3.1-flash-lite' : '')))
    .split(',').map(m => m.trim()).filter(m => m && m !== model)
    .forEach(m => models.push(m));

  function retriable(status) {
    return status === 0 || status === 408 || status === 429 || status >= 500;
  }

  try {
    let result = null;
    const deadline = Date.now() + DEADLINE_MS;

    async function attempt(model, capMs, noThinking) {
      if (provider === 'gemini') {
        return callGemini({ base, key, model, system, user, json, temperature, ms: capMs, noThinking });
      }
      if (isRouter9) {
        // 9router local via Netlify Function proxy (sem chave, OpenAI-compatível)
        return callOpenAiCompatible({ base, key: '', model, system, user, temperature, ms: capMs });
      }
      return callOpenAiCompatible({ base, key, model, system, user, temperature, ms: capMs });
    }

    // Até 2 rodadas sobre a cadeia de modelos, sempre respeitando o teto total:
    // 503/"high demand" volta rápido, então repetir cabe no orçamento.
    outer: for (let round = 0; round < 2; round++) {
      for (let i = 0; i < models.length; i++) {
        const remaining = deadline - Date.now();
        if (remaining < 1200) break outer;
        const cap = Math.min(i === 0 ? TIMEOUT_MS : TIMEOUT_FALLBACK_MS, remaining);
        result = await attempt(models[i], cap, false);

        // Modelo que recusa o campo thinkingConfig: repete sem ele.
        if (result.error !== undefined && result.status === 400 && /thinking/i.test(String(result.error))) {
          const left = deadline - Date.now();
          if (left > 1200) result = await attempt(models[i], Math.min(cap, left), true);
        }

        if (result.error === undefined) break outer;
        if (!retriable(result.status)) break outer;
      }
    }

    if (result.error !== undefined) {
      let detail = result.error;
      try {
        const parsed = JSON.parse(detail);
        detail = (parsed.error && (parsed.error.message || parsed.error)) || detail;
      } catch (e) { /* texto puro */ }
      return upstreamError(result.status, String(detail).slice(0, 300));
    }

    const text = (result.text || '').trim();
    if (!text) return reply(502, { error: 'O provedor não retornou texto (possível bloqueio de conteúdo).' });
    return reply(200, doctrine
      ? { text, engine: DOCTRINE_ID, mode, sop: { code: SOP_CODE, version: SOP_VERSION } }
      : { text });
  } catch (err) {
    return reply(502, { error: 'Falha ao falar com o provedor: ' + (err && err.message ? err.message : String(err)) });
  }
};
