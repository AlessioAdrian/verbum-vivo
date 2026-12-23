const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQ = 20;
const ipHits = new Map();

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = ipHits.get(ip) || { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };

  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + RATE_LIMIT_WINDOW_MS;
  }

  entry.count += 1;
  ipHits.set(ip, entry);
  return entry.count <= RATE_LIMIT_MAX_REQ;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método não permitido." });
  }

  const ip =
    (req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    req.socket?.remoteAddress ||
    "unknown";

  if (!checkRateLimit(ip)) {
    return res.status(429).json({
      error: "Muitas consultas em pouco tempo. Aguarde um minuto e tente novamente."
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "GEMINI_API_KEY não configurada na Vercel."
    });
  }

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const pergunta = String(body.pergunta || "").trim();
  const contexto = String(body.contexto || "").trim();

  if (!pergunta) {
    return res.status(400).json({ error: "Informe uma pergunta." });
  }

  if (pergunta.length > 2000 || contexto.length > 600) {
    return res.status(400).json({
      error: "Pergunta ou contexto muito longos."
    });
  }

  const systemInstruction =
    "Você é um assistente de estudo bíblico e teologia católica. " +
    "Responda em português claro, acolhedor e didático, fundamentado na Bíblia Católica " +
    "(73 livros, incluindo deuterocanônicos), no Catecismo da Igreja Católica e no Magistério. " +
    "Quando houver nuances históricas, exegéticas ou espirituais, explique com clareza e sem tom dogmático indevido.";

  const prompt = contexto
    ? `Contexto selecionado: ${contexto}\nPergunta do usuário: ${pergunta}`
    : pergunta;

  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: "user", parts: [{ text: prompt }] }]
        })
      }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || "Falha ao consultar o Gemini."
      });
    }

    const resposta =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("")
        .trim() || "Não foi possível gerar uma resposta.";

    return res.status(200).json({ resposta });
  } catch {
    return res.status(500).json({
      error: "Erro interno ao conectar com o serviço de teologia."
    });
  }
}
