const TEST_SUBMISSION_URL =
  "https://prewww1.aeat.es/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP";
const TEST_QR_URL = "https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR";

class VerifactuConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "VerifactuConfigError";
    this.statusCode = 503;
  }
}

const required = (env, name) => {
  const value = env[name];
  if (!value || !value.trim()) {
    throw new VerifactuConfigError(`Falta configurar ${name}`);
  }
  return value.trim();
};

const maxLength = (value, name, maximum) => {
  if (value.length > maximum) {
    throw new VerifactuConfigError(`${name} admite hasta ${maximum} caracteres`);
  }
  return value;
};

const validNif = (value, name) => {
  if (!/^[A-Z0-9]{9}$/i.test(value)) {
    throw new VerifactuConfigError(`${name} debe tener formato NIF español de 9 caracteres`);
  }
  return value.toUpperCase();
};

const getVerifactuConfig = (env = process.env) => {
  if (env.VERIFACTU_ENV !== "test") {
    throw new VerifactuConfigError(
      "VeriFactu solo está habilitado con VERIFACTU_ENV=test"
    );
  }

  const apiKey = required(env, "VERIFACTU_API_KEY");
  if (apiKey.length < 32) {
    throw new VerifactuConfigError("VERIFACTU_API_KEY debe tener al menos 32 caracteres");
  }

  const systemId = required(env, "VERIFACTU_SYSTEM_ID");
  if (systemId.length > 2) {
    throw new VerifactuConfigError("VERIFACTU_SYSTEM_ID admite hasta 2 caracteres");
  }

  const issuerName = maxLength(
    required(env, "VERIFACTU_ISSUER_NAME"),
    "VERIFACTU_ISSUER_NAME",
    120
  );
  const issuerNif = validNif(
    required(env, "VERIFACTU_ISSUER_NIF"),
    "VERIFACTU_ISSUER_NIF"
  );
  const issuerAddress = maxLength(
    required(env, "VERIFACTU_ISSUER_ADDRESS"),
    "VERIFACTU_ISSUER_ADDRESS",
    250
  );
  const systemDeveloperName = maxLength(
    required(env, "VERIFACTU_SYSTEM_DEVELOPER_NAME"),
    "VERIFACTU_SYSTEM_DEVELOPER_NAME",
    120
  );
  const systemNif = validNif(
    required(env, "VERIFACTU_SYSTEM_NIF"),
    "VERIFACTU_SYSTEM_NIF"
  );

  return {
    submissionUrl: TEST_SUBMISSION_URL,
    qrUrl: TEST_QR_URL,
    apiKey,
    pfxPath: required(env, "VERIFACTU_CERT_PFX_PATH"),
    pfxPassphrase: required(env, "VERIFACTU_CERT_PFX_PASSWORD"),
    issuer: {
      name: issuerName,
      nif: issuerNif,
      address: issuerAddress,
    },
    system: {
      developerName: systemDeveloperName,
      productName: maxLength(
        required(env, "VERIFACTU_SYSTEM_NAME"),
        "VERIFACTU_SYSTEM_NAME",
        30
      ),
      nif: systemNif,
      id: systemId,
      version: maxLength(
        required(env, "VERIFACTU_SYSTEM_VERSION"),
        "VERIFACTU_SYSTEM_VERSION",
        50
      ),
      installation: maxLength(
        required(env, "VERIFACTU_INSTALLATION_ID"),
        "VERIFACTU_INSTALLATION_ID",
        100
      ),
    },
  };
};

module.exports = {
  TEST_QR_URL,
  TEST_SUBMISSION_URL,
  VerifactuConfigError,
  getVerifactuConfig,
};
