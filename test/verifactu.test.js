const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const { XMLParser } = require("fast-xml-parser");
const {
  TEST_QR_URL,
  TEST_SUBMISSION_URL,
  VerifactuConfigError,
  getVerifactuConfig,
} = require("../config/verifactu");
const InvoiceModel = require("../models/Invoice");
const { parseAeatResponse } = require("../services/verifactu/aeatClient");
const { createInvoicePdf } = require("../services/verifactu/invoicePdf");
const requireVerifactuApiKey = require("../middleware/verifactuApiKey");
const {
  buildQrUrl,
  buildRecord,
  generateHash,
  InvoiceValidationError,
  normalizeInvoice,
} = require("../services/verifactu/invoice");

const issuer = {
  name: "Emisor de prueba",
  nif: "89890001K",
  address: "Calle de prueba 1, Madrid",
};
const system = {
  developerName: "Desarrollador de prueba",
  productName: "HPPBack",
  nif: "89890001K",
  id: "1",
  version: "1.0.0",
  installation: "test-installation",
};
const inputInvoice = {
  invoiceType: "F1",
  number: "TEST-2026-0001",
  issueDate: "2026-12-07",
  description: "Venta de prueba",
  customer: {
    name: "Cliente <prueba> & compañía",
    nif: "12345678Z",
    address: "Calle cliente 2, Madrid",
  },
  lines: [
    { description: "Artículo de prueba", quantity: 1, unitPrice: 100, vatRate: 21 },
  ],
};

const testEnvironment = {
  VERIFACTU_ENV: "test",
  VERIFACTU_API_KEY: "0123456789abcdef0123456789abcdef",
  VERIFACTU_CERT_PFX_PATH: "C:\\private\\test.pfx",
  VERIFACTU_CERT_PFX_PASSWORD: "test-only",
  VERIFACTU_ISSUER_NAME: issuer.name,
  VERIFACTU_ISSUER_NIF: issuer.nif,
  VERIFACTU_ISSUER_ADDRESS: issuer.address,
  VERIFACTU_SYSTEM_DEVELOPER_NAME: system.developerName,
  VERIFACTU_SYSTEM_NIF: system.nif,
  VERIFACTU_SYSTEM_NAME: system.productName,
  VERIFACTU_SYSTEM_ID: system.id,
  VERIFACTU_SYSTEM_VERSION: system.version,
  VERIFACTU_INSTALLATION_ID: system.installation,
};

test("normalizes an F1 invoice and derives tax totals from its lines", () => {
  const invoice = normalizeInvoice(inputInvoice, issuer);

  assert.equal(invoice.invoiceType, "F1");
  assert.equal(invoice.issueDate, "07-12-2026");
  assert.equal(invoice.vatTotal, 21);
  assert.equal(invoice.total, 121);
  assert.deepEqual(invoice.vatBreakdown, [
    { rate: 21, baseAmount: 100, vatAmount: 21 },
  ]);
});

test("rejects invalid dates, missing customer data, and zero-rated unsupported lines", () => {
  assert.throws(
    () => normalizeInvoice({ ...inputInvoice, invoiceType: "F2" }, issuer),
    InvoiceValidationError
  );
  assert.throws(
    () => normalizeInvoice({ ...inputInvoice, issueDate: "2026-02-29" }, issuer),
    InvoiceValidationError
  );
  assert.throws(
    () =>
      normalizeInvoice(
        {
          ...inputInvoice,
          customer: { name: "Cliente", nif: "12345678Z" },
        },
        issuer
      ),
    InvoiceValidationError
  );
  assert.throws(
    () =>
      normalizeInvoice(
        {
          ...inputInvoice,
          lines: [{ ...inputInvoice.lines[0], vatRate: 0 }],
        },
        issuer
      ),
    InvoiceValidationError
  );
});

test("builds the official SHA-256 hash input and chains the previous record", () => {
  const invoice = normalizeInvoice(inputInvoice, issuer);
  const generatedAt = "2026-12-07T12:00:00+00:00";
  const first = buildRecord({ invoice, system, generatedAt });
  assert.equal(
    first.hash,
    "39D4C2C65596CC9F180827F12794BA997DA23CB6608622A7C524E2A36C36F31D"
  );
  assert.equal(
    first.hash,
    generateHash({
      issuerNif: issuer.nif,
      number: invoice.number,
      issueDate: invoice.issueDate,
      vatTotal: invoice.vatTotal,
      total: invoice.total,
      previousHash: "",
      generatedAt,
    }).hash
  );
  assert.equal(
    crypto
      .createHash("sha256")
      .update(first.hashInput, "utf8")
      .digest("hex")
      .toUpperCase(),
    first.hash
  );
  assert.match(first.hash, /^[A-F0-9]{64}$/);
  assert.match(first.soapEnvelope, /<sf:PrimerRegistro>S<\/sf:PrimerRegistro>/);
  assert.match(first.soapEnvelope, /Cliente &lt;prueba&gt; &amp; compañía/);

  const previousInvoice = {
    _id: "previous-id",
    number: "TEST-2026-0000",
    issueDate: "06-12-2026",
    record: { hash: "A".repeat(64) },
  };
  const next = buildRecord({ invoice, previousInvoice, system, generatedAt });
  assert.equal(next.previousHash, previousInvoice.record.hash);
  assert.match(next.soapEnvelope, /<sf:RegistroAnterior>/);
  assert.match(next.soapEnvelope, /<sf:NumSerieFactura>TEST-2026-0000<\/sf:NumSerieFactura>/);

  const parsed = new XMLParser({ removeNSPrefix: true }).parse(next.soapEnvelope);
  assert.ok(parsed.Envelope.Body.RegFactuSistemaFacturacion);
});

test("validates and retains the generated invoice record before storage", () => {
  const invoice = normalizeInvoice(inputInvoice, issuer);
  invoice.qrUrl = buildQrUrl(invoice, TEST_QR_URL);
  const record = buildRecord({
    invoice,
    system,
    generatedAt: "2026-12-07T12:00:00+00:00",
  });
  const document = new InvoiceModel({
    ...invoice,
    sequence: 1,
    record,
    submission: { status: "pending" },
    pdf: Buffer.from("%PDF-test"),
  });

  assert.equal(document.validateSync(), undefined);
  assert.equal(document.record.soapEnvelope, record.soapEnvelope);
});

test("builds a QR URL with only the AEAT test endpoint", () => {
  const invoice = normalizeInvoice(inputInvoice, issuer);
  const qrUrl = new URL(buildQrUrl(invoice, TEST_QR_URL));

  assert.equal(qrUrl.origin, "https://prewww2.aeat.es");
  assert.equal(qrUrl.pathname, "/wlpl/TIKE-CONT/ValidarQR");
  assert.equal(qrUrl.searchParams.get("nif"), issuer.nif);
  assert.equal(qrUrl.searchParams.get("numserie"), invoice.number);
  assert.equal(qrUrl.searchParams.get("fecha"), "07-12-2026");
  assert.equal(qrUrl.searchParams.get("importe"), "121.00");
});

test("fails closed outside test and ignores endpoint overrides", () => {
  assert.throws(
    () => getVerifactuConfig({ ...testEnvironment, VERIFACTU_ENV: "production" }),
    VerifactuConfigError
  );

  const config = getVerifactuConfig({
    ...testEnvironment,
    VERIFACTU_ENDPOINT: "https://www1.agenciatributaria.gob.es/production",
  });
  assert.equal(config.submissionUrl, TEST_SUBMISSION_URL);
  assert.equal(new URL(config.submissionUrl).hostname, "prewww1.aeat.es");
});

test("protects invoice routes with an API key and blocks non-test environments", () => {
  const previousEnvironment = process.env.VERIFACTU_ENV;
  const previousApiKey = process.env.VERIFACTU_API_KEY;
  let statusCode;
  let body;
  let calledNext;
  const response = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(value) {
      body = value;
      return this;
    },
  };
  const invoke = (provided) =>
    requireVerifactuApiKey(
      { get: () => provided },
      response,
      () => {
        calledNext = true;
      }
    );

  try {
    process.env.VERIFACTU_ENV = "production";
    process.env.VERIFACTU_API_KEY = testEnvironment.VERIFACTU_API_KEY;
    calledNext = false;
    invoke(testEnvironment.VERIFACTU_API_KEY);
    assert.equal(statusCode, 503);
    assert.equal(calledNext, false);

    process.env.VERIFACTU_ENV = "test";
    calledNext = false;
    invoke("wrong-key");
    assert.equal(statusCode, 401);
    assert.equal(calledNext, false);

    invoke(testEnvironment.VERIFACTU_API_KEY);
    assert.equal(calledNext, true);
  } finally {
    if (previousEnvironment === undefined) delete process.env.VERIFACTU_ENV;
    else process.env.VERIFACTU_ENV = previousEnvironment;
    if (previousApiKey === undefined) delete process.env.VERIFACTU_API_KEY;
    else process.env.VERIFACTU_API_KEY = previousApiKey;
  }
});

test("parses accepted, duplicate, rejected, and SOAP fault responses", () => {
  const accepted = parseAeatResponse(
    "<soap:Envelope><soap:Body><RespuestaRegFactuSistemaFacturacion>" +
      "<CSV>ABC123</CSV><EstadoEnvio>Correcto</EstadoEnvio>" +
      "<RespuestaLinea><EstadoRegistro>Correcto</EstadoRegistro></RespuestaLinea>" +
      "</RespuestaRegFactuSistemaFacturacion></soap:Body></soap:Envelope>"
  );
  assert.equal(accepted.status, "accepted");
  assert.equal(accepted.csv, "ABC123");

  const duplicate = parseAeatResponse(
    "<Envelope><Body><RespuestaRegFactuSistemaFacturacion>" +
      "<RespuestaLinea><EstadoRegistro>Incorrecto</EstadoRegistro>" +
      "<RegistroDuplicado><EstadoRegistroDuplicado>Correcto</EstadoRegistroDuplicado>" +
      "</RegistroDuplicado></RespuestaLinea></RespuestaRegFactuSistemaFacturacion>" +
      "</Body></Envelope>"
  );
  assert.equal(duplicate.status, "accepted");

  const rejected = parseAeatResponse(
    "<Envelope><Body><RespuestaRegFactuSistemaFacturacion>" +
      "<RespuestaLinea><EstadoRegistro>Incorrecto</EstadoRegistro>" +
      "<CodigoErrorRegistro>2000</CodigoErrorRegistro>" +
      "</RespuestaLinea></RespuestaRegFactuSistemaFacturacion></Body></Envelope>"
  );
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.rows[0].errorCode, "2000");
  assert.throws(
    () => parseAeatResponse("<Envelope><Body><Fault><faultstring>invalid</faultstring></Fault></Body></Envelope>"),
    /AEAT rechazó la petición SOAP: invalid/
  );
});

test("creates a PDF invoice with an embedded QR image", async () => {
  const invoice = normalizeInvoice(inputInvoice, issuer);
  invoice.qrUrl = buildQrUrl(invoice, TEST_QR_URL);
  const pdf = await createInvoicePdf(invoice);

  assert.equal(pdf.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.ok(pdf.length > 1000);
  assert.match(pdf.toString("latin1"), /\/Subtype \/Image/);
});
