const CS_ACTIONS = {
  LEAD_REPLACEMENT: {
    label: "Lead Replacement",
    queueType: "LEAD_REPLACEMENT",
    inputFields: [
      { key: "lead_replacement_order_id", column: "cs_lead_replacement_order_id", required: true, type: "text" },
      { key: "lead_replacement_notes", column: "cs_lead_replacement_notes", required: false, type: "text" }
    ],
    metaColumns: {
      by: "cs_lead_replacement_by",
      byUserId: "cs_lead_replacement_by_user_id",
      at: "cs_lead_replacement_at"
    }
  },
  WAREHOUSE_DEBIT_NOTE_RAISED: {
    label: "Warehouse Debit Note Raised",
    queueType: "WAREHOUSE_DEBIT_NOTE_RAISED",
    inputFields: [
      { key: "warehouse_debit_note_amount", column: "cs_warehouse_debit_note_amount", required: true, type: "amount" },
      { key: "warehouse_debit_note_notes", column: "cs_warehouse_debit_note_notes", required: false, type: "text" }
    ],
    metaColumns: {
      by: "cs_warehouse_debit_note_by",
      byUserId: "cs_warehouse_debit_note_by_user_id",
      at: "cs_warehouse_debit_note_at"
    }
  },
  STORE_CREDIT_ISSUED: {
    label: "Store Credit Issued",
    queueType: "STORE_CREDIT_ISSUED",
    inputFields: [
      { key: "store_credit_issued_amount", column: "cs_store_credit_issued_amount", required: true, type: "amount" },
      { key: "store_credit_issued_notes", column: "cs_store_credit_issued_notes", required: false, type: "text" },
      { key: "store_credit_issued_approved_by", column: "cs_store_credit_issued_approved_by", required: true, type: "text" }
    ],
    metaColumns: {
      by: "cs_store_credit_issued_by",
      byUserId: "cs_store_credit_issued_by_user_id",
      at: "cs_store_credit_issued_at"
    }
  },
  REFUND_ISSUED: {
    label: "Refund Issued",
    queueType: "REFUND_ISSUED",
    inputFields: [
      { key: "refund_issued_amount", column: "cs_refund_issued_amount", required: true, type: "amount" },
      { key: "refund_issued_notes", column: "cs_refund_issued_notes", required: false, type: "text" },
      { key: "refund_issued_approved_by", column: "cs_refund_issued_approved_by", required: true, type: "text" }
    ],
    metaColumns: {
      by: "cs_refund_issued_by",
      byUserId: "cs_refund_issued_by_user_id",
      at: "cs_refund_issued_at"
    }
  }
};

const CS_ACTION_ALIASES = {
  "LEAD REPLACEMENT": "LEAD_REPLACEMENT",
  "WAREHOUSE DEBIT NOTE RAISED": "WAREHOUSE_DEBIT_NOTE_RAISED",
  "STORE CREDIT ISSUED": "STORE_CREDIT_ISSUED",
  "REFUND ISSUED": "REFUND_ISSUED"
};

const CS_FIELD_LABELS = {
  cs_lead_replacement_order_id: "Lead Replacement Order ID",
  cs_lead_replacement_notes: "Lead Replacement Notes",
  cs_warehouse_debit_note_amount: "Warehouse Debit Note Amount",
  cs_warehouse_debit_note_notes: "Warehouse Debit Note Notes",
  cs_store_credit_issued_amount: "Store Credit Amount",
  cs_store_credit_issued_notes: "Store Credit Notes",
  cs_store_credit_issued_approved_by: "Store Credit Approved By",
  cs_refund_issued_amount: "Refund Amount",
  cs_refund_issued_notes: "Refund Notes",
  cs_refund_issued_approved_by: "Refund Approved By"
};

function cleanText(value) {
  return String(value ?? "").trim();
}

function normalizeCsActionType(value) {
  const raw = cleanText(value).toUpperCase().replace(/[ -]+/g, "_");
  if (!raw) return "";
  if (CS_ACTIONS[raw]) return raw;
  return CS_ACTION_ALIASES[raw] || "";
}

function parseCsAmount(value) {
  const raw = cleanText(value);
  if (!raw) return null;
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100) / 100;
}

function formatCsAmount(value) {
  if (value === null || value === undefined || value === "") return "";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "";
  return amount.toFixed(2);
}

function getCsActionConfig(actionType) {
  const normalized = normalizeCsActionType(actionType);
  return normalized ? CS_ACTIONS[normalized] : null;
}

function buildCsActionPlan({ actionType, submitted = {}, row = {}, agentName = "", agentUserId = null, now = new Date().toISOString() }) {
  const config = getCsActionConfig(actionType);
  if (!config) {
    const err = new Error("Valid CS action is required");
    err.statusCode = 400;
    throw err;
  }

  const normalizedValues = {};
  const changes = [];
  const masterPatch = {
    [config.metaColumns.by]: cleanText(agentName) || null,
    [config.metaColumns.byUserId]: agentUserId || null,
    [config.metaColumns.at]: now
  };

  for (const field of config.inputFields) {
    const rawValue = submitted[field.key];
    const normalizedValue = field.type === "amount"
      ? parseCsAmount(rawValue)
      : cleanText(rawValue) || null;

    if (field.required && (normalizedValue === null || normalizedValue === "")) {
      const err = new Error(`${CS_FIELD_LABELS[field.column] || field.key} is required`);
      err.statusCode = 400;
      throw err;
    }

    normalizedValues[field.key] = normalizedValue;
    masterPatch[field.column] = normalizedValue;

    const currentValue = field.type === "amount"
      ? (row[field.column] === null || row[field.column] === undefined ? null : Number(row[field.column]))
      : cleanText(row[field.column]) || null;

    const valuesDiffer = field.type === "amount"
      ? (currentValue === null ? normalizedValue !== null : Number(currentValue) !== Number(normalizedValue))
      : currentValue !== normalizedValue;

    if (valuesDiffer) {
      changes.push({
        field_name: field.column,
        old_value: field.type === "amount" ? formatCsAmount(currentValue) : cleanText(row[field.column]) || "",
        new_value: field.type === "amount" ? formatCsAmount(normalizedValue) : normalizedValue || ""
      });
    }
  }

  if (!changes.length) {
    const err = new Error("No changes detected");
    err.statusCode = 400;
    throw err;
  }

  return {
    actionType: normalizeCsActionType(actionType),
    actionLabel: config.label,
    queueType: config.queueType,
    normalizedValues,
    masterPatch,
    changes
  };
}

function getCsActionSummary(row = {}) {
  const candidates = [
    {
      actionType: "LEAD_REPLACEMENT",
      at: row.cs_lead_replacement_at,
      by: row.cs_lead_replacement_by,
      summary: row.cs_lead_replacement_order_id || row.cs_lead_replacement_notes || ""
    },
    {
      actionType: "WAREHOUSE_DEBIT_NOTE_RAISED",
      at: row.cs_warehouse_debit_note_at,
      by: row.cs_warehouse_debit_note_by,
      summary: row.cs_warehouse_debit_note_amount ? `₹${formatCsAmount(row.cs_warehouse_debit_note_amount)}` : row.cs_warehouse_debit_note_notes || ""
    },
    {
      actionType: "STORE_CREDIT_ISSUED",
      at: row.cs_store_credit_issued_at,
      by: row.cs_store_credit_issued_by,
      summary: row.cs_store_credit_issued_amount ? `₹${formatCsAmount(row.cs_store_credit_issued_amount)}` : row.cs_store_credit_issued_notes || ""
    },
    {
      actionType: "REFUND_ISSUED",
      at: row.cs_refund_issued_at,
      by: row.cs_refund_issued_by,
      summary: row.cs_refund_issued_amount ? `₹${formatCsAmount(row.cs_refund_issued_amount)}` : row.cs_refund_issued_notes || ""
    }
  ].filter(item => item.at);

  if (!candidates.length) {
    return {
      latestActionType: "",
      latestActionLabel: "",
      latestActionBy: "",
      latestActionAt: ""
    };
  }

  candidates.sort((a, b) => {
    const aTime = new Date(a.at).getTime();
    const bTime = new Date(b.at).getTime();
    return bTime - aTime;
  });

  const latest = candidates[0];
  return {
    latestActionType: latest.actionType,
    latestActionLabel: CS_ACTIONS[latest.actionType]?.label || latest.actionType,
    latestActionBy: latest.by || "",
    latestActionAt: latest.at || "",
    latestActionSummary: latest.summary || ""
  };
}

module.exports = {
  CS_ACTIONS,
  CS_FIELD_LABELS,
  buildCsActionPlan,
  cleanText,
  formatCsAmount,
  getCsActionConfig,
  getCsActionSummary,
  normalizeCsActionType,
  parseCsAmount
};
