const crypto = require("crypto");

const INPUT_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DECIMAL = /^\d{1,12}(?:\.\d{1,3})?$/;
const MONEY = /^\d{1,12}(?:\.\d{1,2})?$/;

class InvoiceValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "InvoiceValidationError";
    this.statusCode = 400;
  }
}

const requireText = (value, label, maxLength) => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new InvoiceValidationError(
      `${label} es obligatorio y no puede superar ${maxLength} caracteres`
    );
  }
  return value.trim();
};

const requireSpanishNif = (value, label) => {
  const nif = requireText(value, label, 9);
  if (!/^[A-Z0-9]{9}$/i.test(nif)) {
    throw new InvoiceValidationError(`${label} debe tener formato NIF español de 9 caracteres`);
  }
  return nif.toUpperCase();
};

const roundCents = (value) => Math.round(value + Number.EPSILON);

const parseDecimal = (value, label, pattern = MONEY) => {
  const normalized = typeof value === "number" ? String(value) : value;
  if (typeof normalized !== "string" || !pattern.test(normalized)) {
    throw new InvoiceValidationError(`${label} no tiene un formato numérico válido`);
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) {
    throw new InvoiceValidationError(`${label} debe ser un número finito`);
  }
  return parsed;
};

const toAeatDate = (isoDate) => {
  if (typeof isoDate !== "string" || !INPUT_DATE.test(isoDate)) {
    throw new InvoiceValidationError("issueDate debe tener formato YYYY-MM-DD");
  }
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== isoDate) {
    throw new InvoiceValidationError("issueDate no es una fecha válida");
  }
  return `${isoDate.slice(8, 10)}-${isoDate.slice(5, 7)}-${isoDate.slice(0, 4)}`;
};

const normalizeInvoice = (payload, issuer) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new InvoiceValidationError("El cuerpo debe contener una factura");
  }

  const number = requireText(payload.number, "number", 60);
  if (payload.invoiceType !== "F1") {
    throw new InvoiceValidationError(
      "Esta versión solo admite invoiceType=F1 (factura ordinaria)"
    );
  }
  const issueDate = toAeatDate(payload.issueDate);
  const description = requireText(payload.description, "description", 500);
  const customer = payload.customer;
  if (!customer || typeof customer !== "object" || Array.isArray(customer)) {
    throw new InvoiceValidationError("customer es obligatorio para una factura F1");
  }

  const customerName = requireText(customer.name, "customer.name", 120);
  const customerNif = requireSpanishNif(customer.nif, "customer.nif");
  const customerAddress = requireText(customer.address, "customer.address", 250);
  if (!Array.isArray(payload.lines) || payload.lines.length === 0) {
    throw new InvoiceValidationError("La factura debe incluir al menos una línea");
  }
  if (payload.lines.length > 100) {
    throw new InvoiceValidationError("La factura no puede superar 100 líneas");
  }

  const vatGroups = new Map();
  const lines = payload.lines.map((line, index) => {
    if (!line || typeof line !== "object" || Array.isArray(line)) {
      throw new InvoiceValidationError(`lines[${index}] no es válida`);
    }

    const lineDescription = requireText(
      line.description,
      `lines[${index}].description`,
      250
    );
    const quantity = parseDecimal(
      line.quantity,
      `lines[${index}].quantity`,
      DECIMAL
    );
    const unitPrice = parseDecimal(
      line.unitPrice,
      `lines[${index}].unitPrice`,
      MONEY
    );
    const vatRate = parseDecimal(line.vatRate, `lines[${index}].vatRate`);
    if (quantity <= 0 || unitPrice < 0 || vatRate <= 0 || vatRate > 100) {
      throw new InvoiceValidationError(
        `lines[${index}] debe tener cantidad positiva, precio no negativo e IVA entre 0 y 100`
      );
    }

    const baseCents = roundCents(quantity * unitPrice * 100);
    const key = vatRate.toFixed(2);
    const group = vatGroups.get(key) || { rate: vatRate, baseCents: 0 };
    group.baseCents += baseCents;
    vatGroups.set(key, group);
    return {
      description: lineDescription,
      quantity,
      unitPrice,
      vatRate,
      baseAmount: baseCents / 100,
    };
  });

  if (vatGroups.size > 12) {
    throw new InvoiceValidationError("AEAT admite hasta 12 líneas de desglose fiscal");
  }

  const vatBreakdown = Array.from(vatGroups.values()).map((group) => {
    const vatCents = roundCents((group.baseCents * group.rate) / 100);
    return {
      rate: group.rate,
      baseCents: group.baseCents,
      vatCents,
      baseAmount: group.baseCents / 100,
      vatAmount: vatCents / 100,
    };
  });
  const vatTotalCents = vatBreakdown.reduce((sum, group) => sum + group.vatCents, 0);
  const baseTotalCents = vatBreakdown.reduce(
    (sum, group) => sum + group.baseCents,
    0
  );
  if (baseTotalCents <= 0) {
    throw new InvoiceValidationError("El importe de la factura debe ser mayor que cero");
  }

  const lineTaxByRate = new Map(
    vatBreakdown.map((group) => [group.rate.toFixed(2), group.vatCents])
  );
  const lineBaseByRate = new Map(
    vatBreakdown.map((group) => [group.rate.toFixed(2), group.baseCents])
  );
  const taxAllocatedByRate = new Map();
  const baseAllocatedByRate = new Map();
  for (const line of lines) {
    const key = line.vatRate.toFixed(2);
    const assignedBase = baseAllocatedByRate.get(key) || 0;
    const groupBase = lineBaseByRate.get(key);
    const nextBase = assignedBase + roundCents(line.quantity * line.unitPrice * 100);
    baseAllocatedByRate.set(key, nextBase);
    const assignedTax = taxAllocatedByRate.get(key) || 0;
    const group = vatBreakdown.find((item) => item.rate.toFixed(2) === key);
    const cumulativeTax = roundCents((nextBase * line.vatRate) / 100);
    line.vatAmount = (cumulativeTax - assignedTax) / 100;
    taxAllocatedByRate.set(key, cumulativeTax);
    line.baseAmount = roundCents(line.quantity * line.unitPrice * 100) / 100;
    if (nextBase > groupBase || cumulativeTax > lineTaxByRate.get(key) || !group) {
      throw new InvoiceValidationError("No se pudieron cuadrar los importes de la factura");
    }
  }

  return {
    invoiceType: "F1",
    number,
    issueDate,
    description,
    issuer,
    customer: {
      name: customerName,
      nif: customerNif,
      address: customerAddress,
    },
    lines,
    vatBreakdown: vatBreakdown.map(({ rate, baseAmount, vatAmount }) => ({
      rate,
      baseAmount,
      vatAmount,
    })),
    vatTotal: vatTotalCents / 100,
    total: (baseTotalCents + vatTotalCents) / 100,
  };
};

const buildQrUrl = (invoice, baseUrl) => {
  const url = new URL(baseUrl);
  url.searchParams.set("nif", invoice.issuer.nif);
  url.searchParams.set("numserie", invoice.number);
  url.searchParams.set("fecha", invoice.issueDate);
  url.searchParams.set("importe", invoice.total.toFixed(2));
  return url.toString();
};

const generateHash = ({
  issuerNif,
  number,
  issueDate,
  vatTotal,
  total,
  previousHash,
  generatedAt,
}) => {
  const hashInput = [
    `IDEmisorFactura=${issuerNif}`,
    `NumSerieFactura=${number}`,
    `FechaExpedicionFactura=${issueDate}`,
    "TipoFactura=F1",
    `CuotaTotal=${vatTotal.toFixed(2)}`,
    `ImporteTotal=${total.toFixed(2)}`,
    `Huella=${previousHash || ""}`,
    `FechaHoraHusoGenRegistro=${generatedAt}`,
  ].join("&");
  const hash = crypto.createHash("sha256").update(hashInput, "utf8").digest("hex").toUpperCase();
  return { hashInput, hash };
};

const xmlEscape = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const tag = (name, value) => `<sf:${name}>${xmlEscape(value)}</sf:${name}>`;

const buildSoapEnvelope = ({ invoice, record, system }) => {
  const taxDetails = invoice.vatBreakdown
    .map(
      (item) =>
        `<sf:DetalleDesglose>${tag("Impuesto", "01")}${tag(
          "ClaveRegimen",
          "01"
        )}${tag("CalificacionOperacion", "S1")}${tag(
          "TipoImpositivo",
          item.rate.toFixed(2)
        )}${tag(
          "BaseImponibleOimporteNoSujeto",
          item.baseAmount.toFixed(2)
        )}${tag("CuotaRepercutida", item.vatAmount.toFixed(2))}</sf:DetalleDesglose>`
    )
    .join("");

  const chain = record.previousHash
    ? `<sf:RegistroAnterior>${tag(
        "IDEmisorFactura",
        invoice.issuer.nif
      )}${tag("NumSerieFactura", record.previousNumber)}${tag(
        "FechaExpedicionFactura",
        record.previousIssueDate
      )}${tag("Huella", record.previousHash)}</sf:RegistroAnterior>`
    : tag("PrimerRegistro", "S");

  const recordXml =
    `<sf:RegistroAlta>${tag("IDVersion", "1.0")}` +
    `<sf:IDFactura>${tag("IDEmisorFactura", invoice.issuer.nif)}${tag(
      "NumSerieFactura",
      invoice.number
    )}${tag("FechaExpedicionFactura", invoice.issueDate)}</sf:IDFactura>` +
    tag("NombreRazonEmisor", invoice.issuer.name) +
    tag("TipoFactura", "F1") +
    tag("DescripcionOperacion", invoice.description) +
    `<sf:Destinatarios><sf:IDDestinatario>${tag(
      "NombreRazon",
      invoice.customer.name
    )}${tag("NIF", invoice.customer.nif)}</sf:IDDestinatario></sf:Destinatarios>` +
    `<sf:Desglose>${taxDetails}</sf:Desglose>` +
    tag("CuotaTotal", invoice.vatTotal.toFixed(2)) +
    tag("ImporteTotal", invoice.total.toFixed(2)) +
    `<sf:Encadenamiento>${chain}</sf:Encadenamiento>` +
    `<sf:SistemaInformatico>${tag("NombreRazon", system.developerName)}${tag(
      "NIF",
      system.nif
    )}${tag("NombreSistemaInformatico", system.productName)}${tag(
      "IdSistemaInformatico",
      system.id
    )}${tag("Version", system.version)}${tag(
      "NumeroInstalacion",
      system.installation
    )}${tag("TipoUsoPosibleSoloVerifactu", "S")}${tag(
      "TipoUsoPosibleMultiOT",
      "N"
    )}${tag("IndicadorMultiplesOT", "N")}</sf:SistemaInformatico>` +
    tag("FechaHoraHusoGenRegistro", record.generatedAt) +
    tag("TipoHuella", "01") +
    tag("Huella", record.hash) +
    "</sf:RegistroAlta>";

  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
    'xmlns:sfLR="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroLR.xsd" ' +
    'xmlns:sf="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroInformacion.xsd">' +
    "<soapenv:Header/><soapenv:Body><sfLR:RegFactuSistemaFacturacion>" +
    `<sfLR:Cabecera><sf:ObligadoEmision>${tag(
      "NombreRazon",
      invoice.issuer.name
    )}${tag("NIF", invoice.issuer.nif)}</sf:ObligadoEmision></sfLR:Cabecera>` +
    `<sfLR:RegistroFactura>${recordXml}</sfLR:RegistroFactura>` +
    "</sfLR:RegFactuSistemaFacturacion></soapenv:Body></soapenv:Envelope>"
  );
};

const buildRecord = ({
  invoice,
  previousInvoice,
  system,
  generatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, "+00:00"),
}) => {
  const previousHash = previousInvoice ? previousInvoice.record.hash : "";
  const { hashInput, hash } = generateHash({
    issuerNif: invoice.issuer.nif,
    number: invoice.number,
    issueDate: invoice.issueDate,
    vatTotal: invoice.vatTotal,
    total: invoice.total,
    previousHash,
    generatedAt,
  });
  const record = {
    version: "1.0",
    generatedAt,
    previousInvoiceId: previousInvoice ? previousInvoice._id : null,
    previousHash,
    previousNumber: previousInvoice ? previousInvoice.number : null,
    previousIssueDate: previousInvoice ? previousInvoice.issueDate : null,
    hashInput,
    hash,
  };
  record.soapEnvelope = buildSoapEnvelope({ invoice, record, system });
  return record;
};

module.exports = {
  InvoiceValidationError,
  buildQrUrl,
  buildRecord,
  generateHash,
  normalizeInvoice,
  toAeatDate,
};
