const crypto = require("crypto");

const requireVerifactuApiKey = (req, res, next) => {
  if (process.env.VERIFACTU_ENV !== "test") {
    return res.status(503).json({
      ok: false,
      msg: "VeriFactu solo está habilitado en el entorno de pruebas",
    });
  }

  const expected = process.env.VERIFACTU_API_KEY;
  if (!expected) {
    return res.status(503).json({
      ok: false,
      msg: "Falta configurar VERIFACTU_API_KEY",
    });
  }

  const provided = req.get("x-verifactu-api-key") || "";
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  if (
    providedBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    return res.status(401).json({ ok: false, msg: "API key no válida" });
  }
  return next();
};

module.exports = requireVerifactuApiKey;
