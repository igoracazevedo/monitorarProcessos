// Vercel Serverless Function - Proxy Oficial DataJud CNJ
// A chave vem da variável DATAJUD_API_KEY (Vercel). A chave pública vigente está na wiki do CNJ
// (https://datajud-wiki.cnj.jus.br/api-publica/acesso) e pode mudar; por isso a reserva abaixo é só para não parar.
const CHAVE_PUBLICA_PADRAO = "cDZHYzlZa0JadVREZDJCendQbXY6SkJlTzNjLV9TRENyQk1RdnFKZGRQdw==";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(200).json({ status: "online", service: "iazjud-datajud-proxy" });
  }

  try {
    const body = req.body || {};
    const processo = body.processo;
    const tribunalHint = body.tribunal;

    if (!processo) {
      return res.status(400).json({ success: false, mensagem: "Número do processo é obrigatório" });
    }

    const numLimpo = String(processo).replace(/\D/g, "");
    
    // O tribunal sai SEMPRE do número CNJ (segmento = dígito 14, tribunal = dígitos 15-16).
    // A dica vinda do app (ex.: "TJ-10") só entra se o CNJ não puder ser lido: ela pode estar em formato errado
    // e o DataJud responde 401 para um índice inexistente (ex.: api_publica_tj-10).
    const TJS_POR_CODIGO = {
      "01": "tjac", "02": "tjal", "03": "tjap", "04": "tjam", "05": "tjba", "06": "tjce", "07": "tjdft",
      "08": "tjes", "09": "tjgo", "10": "tjma", "11": "tjmt", "12": "tjms", "13": "tjmg", "14": "tjpa",
      "15": "tjpb", "16": "tjpr", "17": "tjpe", "18": "tjpi", "19": "tjrj", "20": "tjrn", "21": "tjrs",
      "22": "tjro", "23": "tjrr", "24": "tjsc", "25": "tjse", "26": "tjsp", "27": "tjto"
    };
    let trib = "";
    if (numLimpo.length === 20) {
      const j = numLimpo.substring(13, 14);
      const tr = numLimpo.substring(14, 16);
      if (j === "8") trib = TJS_POR_CODIGO[tr] || "";
      else if (j === "5") trib = `trt${parseInt(tr, 10)}`;
      else if (j === "4") trib = `trf${parseInt(tr, 10)}`;
      else if (j === "3") trib = "stj";
      else if (j === "1") trib = "stf";
      else if (j === "6") trib = `tre-${tr}`;
    }
    if (!trib) {
      const dica = String(tribunalHint || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      if (/^(tj[a-z]{2,4}|trt\d{1,2}|trf\d{1}|stj|stf|tst|tre[a-z]{2})$/.test(dica)) trib = dica;
    }
    if (!trib) {
      return res.status(400).json({ success: false, mensagem: "Tribunal não identificado pelo número CNJ." });
    }

    const datajudUrl = `https://api-publica.datajud.cnj.jus.br/api_publica_${trib}/_search`;
    const datajudResp = await fetch(datajudUrl, {
      method: "POST",
      headers: {
        "Authorization": `APIKey ${process.env.DATAJUD_API_KEY || CHAVE_PUBLICA_PADRAO}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        query: { match: { numeroProcesso: numLimpo } }
      })
    });

    if (!datajudResp.ok) {
      return res.status(datajudResp.status).json({
        success: false,
        mensagem: `Erro DataJud [${datajudResp.status}] (índice api_publica_${trib})`
      });
    }

    const json = await datajudResp.json();
    const hits = json.hits?.hits || [];
    if (!hits.length) {
      return res.json({ success: false, mensagem: "Processo não encontrado no DataJud para o tribunal informado." });
    }

    const fonte = hits[0]._source;
    const movs = (fonte.movimentos || []).map(m => ({
      dataHora: m.dataHora,
      nome: m.nome || m.descricao || "Movimentação registrada"
    }));

    return res.json({
      success: true,
      data: {
        processo: fonte.numeroProcesso,
        tribunal: trib.toUpperCase(),
        classe: fonte.classe?.nome,
        grau: fonte.grau,
        ultimaData: movs.length ? movs[0].dataHora : null,
        movimentos: movs
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, mensagem: err.message });
  }
}
