const https = require("https");
const { XMLParser } = require("fast-xml-parser");

const parser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false,
  removeNSPrefix: true,
  trimValues: true,
});

class AeatSubmissionError extends Error {
  constructor(message) {
    super(message);
    this.name = "AeatSubmissionError";
    this.statusCode = 502;
  }
}

const findKey = (value, wantedKey) => {
  if (!value || typeof value !== "object") return undefined;
  if (Object.prototype.hasOwnProperty.call(value, wantedKey)) {
    return value[wantedKey];
  }
  for (const child of Object.values(value)) {
    const found = findKey(child, wantedKey);
    if (found !== undefined) return found;
  }
  return undefined;
};

const asArray = (value) => (Array.isArray(value) ? value : value ? [value] : []);

const parseAeatResponse = (xml) => {
  let parsed;
  try {
    parsed = parser.parse(xml);
  } catch (error) {
    throw new AeatSubmissionError("AEAT devolvió una respuesta XML no válida");
  }

  const fault = findKey(parsed, "Fault");
  if (fault) {
    const faultMessage =
      typeof fault === "object"
        ? fault.faultstring || fault.Reason?.Text || "Error SOAP de AEAT"
        : String(fault);
    throw new AeatSubmissionError(`AEAT rechazó la petición SOAP: ${faultMessage}`);
  }

  const response = findKey(parsed, "RespuestaRegFactuSistemaFacturacion");
  if (!response || typeof response !== "object") {
    throw new AeatSubmissionError("AEAT devolvió una respuesta sin resultado de envío");
  }

  const rows = asArray(response.RespuestaLinea).map((line) => {
    const duplicate = line.RegistroDuplicado;
    const state =
      duplicate?.EstadoRegistroDuplicado || line.EstadoRegistro || "Incorrecto";
    return {
      state,
      errorCode: line.CodigoErrorRegistro || duplicate?.CodigoErrorRegistro || null,
      errorDescription:
        line.DescripcionErrorRegistro ||
        duplicate?.DescripcionErrorRegistro ||
        null,
    };
  });
  const row = rows[0];
  const status =
    row?.state === "Correcto"
      ? "accepted"
      : row?.state === "AceptadoConErrores"
        ? "accepted_with_errors"
        : "rejected";

  return {
    status,
    submissionState: response.EstadoEnvio || null,
    csv: response.CSV || null,
    rows,
  };
};

const submitToAeat = ({ config, certificate, soapEnvelope }) =>
  new Promise((resolve, reject) => {
    const request = https.request(
      config.submissionUrl,
      {
        method: "POST",
        pfx: certificate,
        passphrase: config.pfxPassphrase,
        rejectUnauthorized: true,
        timeout: 20000,
        headers: {
          "Content-Type": "text/xml; charset=utf-8",
          "Content-Length": Buffer.byteLength(soapEnvelope),
          SOAPAction: '""',
        },
      },
      (response) => {
        const chunks = [];
        let length = 0;
        response.on("data", (chunk) => {
          length += chunk.length;
          if (length > 1024 * 1024) {
            request.destroy(
              new AeatSubmissionError("La respuesta de AEAT supera el límite permitido")
            );
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => {
          const responseXml = Buffer.concat(chunks).toString("utf8");
          if (response.statusCode < 200 || response.statusCode >= 300) {
            reject(
              new AeatSubmissionError(
                `AEAT respondió con HTTP ${response.statusCode}`
              )
            );
            return;
          }
          try {
            resolve(parseAeatResponse(responseXml));
          } catch (error) {
            reject(error);
          }
        });
      }
    );

    request.on("timeout", () => {
      request.destroy(new AeatSubmissionError("Tiempo de espera agotado al contactar AEAT"));
    });
    request.on("error", (error) => {
      reject(
        error instanceof AeatSubmissionError
          ? error
          : new AeatSubmissionError(
              `No se pudo completar el envío a AEAT: ${error.message}`
            )
      );
    });
    request.end(soapEnvelope);
  });

module.exports = {
  AeatSubmissionError,
  parseAeatResponse,
  submitToAeat,
};
