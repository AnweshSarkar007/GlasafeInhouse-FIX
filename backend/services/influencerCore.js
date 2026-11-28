// Creator persistence boundaries. All operations run through the authenticated
// Express service role; browser clients never receive Supabase credentials.
const MAX_BIGINT = 9223372036854775807n;
const { isDeepStrictEqual } = require("node:util");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const QUOTATION_STATUSES = new Set(["accepted", "negotiating", "declined"]);
const NEGOTIATION_PARTIES = new Set(["Creator", "Founder"]);
const CREATOR_TEAMS = new Set(["SOCIAL", "MARKETING"]);
const APPROACH_CHANNELS = new Map([["whatsapp", "Whatsapp"], ["call", "Call"], ["email", "Email"], ["instagram", "Instagram"]]);
const CREATOR_WORKFLOW_NEGOTIATION_DECISIONS = new Set(["above_closing_rate", "awaiting_founder_confirmation", "team_accepted"]);
const CREATOR_WORKFLOW_NEGOTIATION_ACTIONS = new Set(["execution", "send_request_to_anshul", "renegotiate", "founder_confirmation"]);
const CREATOR_WORKFLOW_ROUND_STATUSES = new Set(["pending", "renegotiate", "accepted"]);
const CREATOR_PROFILE_COLUMNS = "id, name, instagram_profile_url, instagram_username, contact_number, email, manager_contact_number, manager_email, city, content_categories, content_language, assigned_team_member_id, followers_count, highest_reel_views, audience_location, previously_worked, total_amount_spent, ads_running_currently, creator_team, relationship_status, created_at, updated_at";

class CreatorError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function objectInput(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new CreatorError(`${name} must be an object`);
  }
  return value;
}

function text(value, name, max, required = false) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new CreatorError(`${name} is required`);
    return null;
  }
  if (typeof value !== "string") throw new CreatorError(`${name} must be text`);
  const clean = value.trim();
  if (!clean && required) throw new CreatorError(`${name} is required`);
  if (clean.length > max) throw new CreatorError(`${name} is too long`);
  return clean || null;
}

function exactInteger(value, name) {
  if (value === undefined || value === null || value === "") return null;
  const raw = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof raw !== "string" || !/^(0|[1-9]\d{0,18})$/.test(raw) || BigInt(raw) > MAX_BIGINT) {
    throw new CreatorError(`${name} must be a non-negative whole number within range`);
  }
  return raw;
}

function exactDecimal(value, name, maxWholeDigits, maxValue) {
  if (value === undefined || value === null || value === "") return null;
  const raw = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
  if (typeof raw !== "string" || !new RegExp(`^(?:0|[1-9]\\d{0,${maxWholeDigits - 1}})(?:\\.\\d{1,2})?$`).test(raw) || (maxValue !== null && Number(raw) > maxValue)) {
    throw new CreatorError(`${name} must be a non-negative amount with at most two decimal places`);
  }
  return raw;
}

function runningAds(value, required = false) {
  const count = exactInteger(value, "Ads running currently");
  if (count === null) {
    if (required) throw new CreatorError("Ads running currently is required");
    return "0";
  }
  if (BigInt(count) > 2147483647n) throw new CreatorError("Ads running currently is too large");
  return count;
}

function creatorTeam(value, required = false) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new CreatorError("Creator team is required");
    return null;
  }
  const normalized = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!CREATOR_TEAMS.has(normalized)) {
    throw new CreatorError("Creator team must be social or performance");
  }
  return normalized;
}

function optionalTime(value, name) {
  const raw = text(value, name, 40);
  if (!raw) return null;
  const parts = raw.match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/);
  if (!parts) {
    throw new CreatorError(`${name} must include a timezone`);
  }
  const [year, month, day, hour, minute, second] = parts.slice(1).map(Number);
  const wall = new Date(Date.UTC(year, month - 1, day, hour, minute, second || 0));
  if (year < 1000 || wall.getUTCFullYear() !== year || wall.getUTCMonth() !== month - 1 ||
      wall.getUTCDate() !== day || wall.getUTCHours() !== hour || wall.getUTCMinutes() !== minute ||
      wall.getUTCSeconds() !== (second || 0)) throw new CreatorError(`${name} is not a valid date`);
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) throw new CreatorError(`${name} is not a valid date`);
  return date.toISOString();
}

function normalizeProfile(value) {
  const input = objectInput(value, "Profile");
  const name = text(input.name, "Creator name", 120, true);
  const username = text(input.instagram_username, "Instagram username", 30, true)?.toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(username)) throw new CreatorError("Invalid Instagram username");
  const url = text(input.instagram_profile_url, "Instagram profile URL", 300);
  if (url) {
    let parsed;
    try { parsed = new URL(url); } catch { throw new CreatorError("Invalid Instagram profile URL"); }
    if (parsed.protocol !== "https:" || !["instagram.com", "www.instagram.com"].includes(parsed.hostname)) {
      throw new CreatorError("Instagram profile URL must be an HTTPS instagram.com link");
    }
  }
  const email = text(input.email, "Email", 254);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new CreatorError("Invalid email");
  const managerEmail = text(input.manager_email, "Manager email", 254);
  if (managerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(managerEmail)) throw new CreatorError("Invalid manager email");
  if (!Array.isArray(input.content_categories ?? [])) throw new CreatorError("Content categories must be a list");
  const categories = (input.content_categories || []).map(item => text(item, "Content category", 80, true));
  if (categories.length > 20) throw new CreatorError("Too many content categories");
  if (typeof input.previously_worked !== "boolean") throw new CreatorError("Previously worked must be Yes or No");
  const assigned = text(input.assigned_team_member_id, "Assigned team member", 36);
  if (assigned && !UUID.test(assigned)) throw new CreatorError("Invalid assigned team member");
  const followers = exactInteger(input.followers_count, "Followers count");
  if (followers === null) throw new CreatorError("Followers count is required");
  const relationshipStatus = input.relationship_status ?? "previously_worked";
  if (!["not_worked_yet", "currently_working", "previously_worked"].includes(relationshipStatus)) throw new CreatorError("Invalid creator relationship status");
  const profile = {
    name, instagram_username: username, instagram_profile_url: url,
    contact_number: text(input.contact_number, "Contact number", 40), email,
    manager_contact_number: text(input.manager_contact_number, "Manager contact number", 40), manager_email: managerEmail,
    city: text(input.city, "City", 120), content_categories: categories,
    content_language: text(input.content_language, "Content language", 120),
    previously_worked: input.previously_worked, relationship_status: relationshipStatus, assigned_team_member_id: assigned,
    followers_count: followers, highest_reel_views: exactInteger(input.highest_reel_views, "Highest reel views"),
    audience_location: text(input.audience_location, "Audience location", 250)
  };
  if (Object.hasOwn(input, "creator_team")) profile.creator_team = creatorTeam(input.creator_team, true);
  if (Object.hasOwn(input, "total_amount_spent") || Object.hasOwn(input, "ads_running_currently")) {
    const amount = exactDecimal(input.total_amount_spent, "Total amount spent", 10, null);
    if (amount === null) throw new CreatorError("Total amount spent is required");
    profile.total_amount_spent = amount;
    profile.ads_running_currently = runningAds(input.ads_running_currently, true);
  }
  return profile;
}

function normalizeFollowup(value) {
  if (value === null || value === undefined) return null;
  const input = objectInput(value, "Follow-up");
  const status = input.status ?? "pending";
  if (!["pending", "completed"].includes(status)) throw new CreatorError("Invalid follow-up status");
  return {
    topic_discussed: text(input.topic_discussed, "Topic discussed", 250, true),
    quoted_price: exactDecimal(input.quoted_price, "Quoted price", 10, null),
    discussion_notes: text(input.discussion_notes, "Discussion notes", 5000),
    contacted_at: optionalTime(input.contacted_at, "Contacted at"),
    next_followup_at: optionalTime(input.next_followup_at, "Next follow-up"),
    status
  };
}

function dateOnly(value, name, required = false) {
  const raw = text(value, name, 10, required);
  if (!raw) return null;
  const parts = raw.match(/^(\d{4})-(\d\d)-(\d\d)$/);
  if (!parts) throw new CreatorError(`${name} must be a valid date`);
  const [year, month, day] = parts.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new CreatorError(`${name} must be a valid date`);
  }
  return raw;
}

function httpUrl(value, name, required = true) {
  const raw = text(value, name, 1000, required);
  if (!raw) return null;
  let parsed;
  try { parsed = new URL(raw); } catch { throw new CreatorError(`${name} must be a valid URL`); }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new CreatorError(`${name} must use HTTP or HTTPS`);
  return raw;
}

function limitedWords(value, name, maxWords, maxCharacters, required = true) {
  const clean = text(value, name, maxCharacters, required);
  if (!clean) return null;
  if (clean.split(/\s+/).filter(Boolean).length > maxWords) {
    throw new CreatorError(`${name} must be ${maxWords} words or fewer`);
  }
  return clean;
}

function approachChannel(value) {
  const normalized = text(value, "Approached via", 20, true)?.toLowerCase();
  const channel = APPROACH_CHANNELS.get(normalized);
  if (!channel) throw new CreatorError("Approached via must be Whatsapp, Call, Email, or Instagram");
  return channel;
}

function quoteLineTotal(months, amount) {
  if (months === null || amount === null) return 0;
  const total = Number(months) * Number(amount);
  if (!Number.isFinite(total) || total > 9999999999.99) throw new CreatorError("Ad Rights total is too large");
  return total;
}

function quoteMoney(value, name) {
  const amount = exactDecimal(value, name, 10, 9999999999.99);
  return amount;
}

function moneyCents(value, name) {
  const amount = exactDecimal(value, name, 10, 9999999999.99);
  if (amount === null) return null;
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function formatMoneyString(cents) {
  const whole = cents / 100n;
  const fraction = String(cents % 100n).padStart(2, "0");
  return fraction === "00" ? String(whole) : `${whole}.${fraction.replace(/0$/, "")}`;
}

function normalizePaymentAdRights(value, current = {}) {
  if (Object.hasOwn(value, "ad_rights_entries")) {
    const rawEntries = text(value.ad_rights_entries, "AD Rights entries", 20000);
    if (!rawEntries) return { provided: true, value: null };
    let entries;
    try { entries = JSON.parse(rawEntries); } catch { throw new CreatorError("AD Rights entries must be valid JSON"); }
    if (!Array.isArray(entries) || entries.length > 50) throw new CreatorError("AD Rights entries must contain 50 records or fewer");
    const normalized = entries.map((entry, index) => {
      const row = objectInput(entry, `AD Rights ${index + 1}`);
      const rate = exactDecimal(row.rate, `AD Rights ${index + 1} rate`, 10, 9999999999.99);
      const months = exactInteger(row.months, `AD Rights ${index + 1} months`);
      if (rate === null || months === null) throw new CreatorError(`AD Rights ${index + 1} rate and number of months must be entered together`);
      if (BigInt(months) < 1n || BigInt(months) > 2147483647n) throw new CreatorError(`AD Rights ${index + 1} months must be a positive whole number within range`);
      const rateCents = moneyCents(rate, `AD Rights ${index + 1} rate`);
      const totalCents = rateCents * BigInt(months);
      return `${rate}*${months}=${formatMoneyString(totalCents)}`;
    });
    return { provided: true, value: normalized.length ? normalized.join(";") : null };
  }
  const hasRate = Object.hasOwn(value, "ad_rights_rate");
  const hasMonths = Object.hasOwn(value, "ad_rights_months");
  if (!hasRate && !hasMonths) return { provided: false, value: current.payment_ad_rights ?? null };
  if (hasRate !== hasMonths) throw new CreatorError("AD Rights rate and number of months must be entered together");
  const rate = exactDecimal(value.ad_rights_rate, "AD Rights rate", 10, 9999999999.99);
  const months = exactInteger(value.ad_rights_months, "AD Rights months");
  if (rate === null && months === null) return { provided: true, value: null };
  if (rate === null || months === null) throw new CreatorError("AD Rights rate and number of months must be entered together");
  if (BigInt(months) < 1n || BigInt(months) > 2147483647n) throw new CreatorError("AD Rights months must be a positive whole number within range");
  const rateCents = moneyCents(rate, "AD Rights rate");
  const totalCents = rateCents * BigInt(months);
  return { provided: true, value: `${rate}*${months}=${formatMoneyString(totalCents)}` };
}

function normalizeApproachQuote(value) {
  const input = objectInput(value, "First quote");
  if (!Array.isArray(input.videos) || input.videos.length < 1 || input.videos.length > 50) {
    throw new CreatorError("First quote must contain between 1 and 50 video rows");
  }
  if (!Array.isArray(input.ad_rights) || input.ad_rights.length > 50) {
    throw new CreatorError("Ad Rights records must be a list of 50 records or fewer");
  }
  let videoTotal = 0;
  let adRightsTotal = 0;
  const videos = input.videos.map((value, index) => {
    const row = objectInput(value, `Video ${index + 1}`);
    const videoCost = quoteMoney(row.video_cost, `Video ${index + 1} cost`);
    if (index === 0 && videoCost === null) throw new CreatorError("Video 1 cost is required");
    const months = exactInteger(row.ad_rights_months, `Video ${index + 1} Ad Rights months`);
    const amount = quoteMoney(row.ad_rights_amount, `Video ${index + 1} Ad Rights amount`);
    if ((months === null) !== (amount === null)) throw new CreatorError(`Video ${index + 1} Ad Rights months and amount must be entered together`);
    videoTotal += videoCost === null ? 0 : Number(videoCost);
    adRightsTotal += quoteLineTotal(months, amount);
    return {
      video_number: index + 1,
      video_cost: videoCost,
      ad_rights_months: months,
      ad_rights_amount: amount
    };
  });
  const adRights = input.ad_rights.map((value, index) => {
    const row = objectInput(value, `Ad Rights ${index + 1}`);
    const months = exactInteger(row.months, `Ad Rights ${index + 1} months`);
    const amount = quoteMoney(row.amount, `Ad Rights ${index + 1} amount`);
    if ((months === null) !== (amount === null)) throw new CreatorError(`Ad Rights ${index + 1} months and amount must be entered together`);
    adRightsTotal += quoteLineTotal(months, amount);
    return { months, amount };
  });
  const totals = [videoTotal, adRightsTotal, videoTotal + adRightsTotal];
  if (totals.some(total => !Number.isFinite(total) || total > 9999999999.99)) throw new CreatorError("Quote total is too large");
  return {
    first_quote: { videos, ad_rights: adRights },
    video_total: videoTotal.toFixed(2),
    ad_rights_total: adRightsTotal.toFixed(2),
    quotation: (videoTotal + adRightsTotal).toFixed(2)
  };
}

function normalizeApproach(value) {
  const input = objectInput(value, "Approach");
  const conceptIdea = limitedWords(input.concept_idea, "Concept of Idea", 100, 1000, false);
  const conceptLink = httpUrl(input.concept_link, "Concept Link", false);
  const scriptLink = httpUrl(input.script_link, "Script Link", false);
  const approach = {
    approach_concept_idea: conceptIdea,
    approach_concept_link: conceptLink,
    approach_script_link: scriptLink,
    approach_remarks: text(input.remarks, "Remarks", 5000),
    approach_date: dateOnly(input.approach_date, "Approach date", true),
    approached_via: approachChannel(input.approached_via),
    ...normalizeApproachQuote(input.quote)
  };
  return approach;
}

function normalizeApproachCommunicationFiles(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 50) {
    throw new CreatorError("Upload between 1 and 50 communication files");
  }
  return value.map((file, index) => {
    const input = objectInput(file, `Communication file ${index + 1}`);
    const id = text(input.id, `Communication file ${index + 1} id`, 80, true);
    const path = text(input.path, `Communication file ${index + 1} path`, 1000, true);
    const fileName = text(input.file_name, `Communication file ${index + 1} name`, 255, true);
    const contentType = text(input.content_type, `Communication file ${index + 1} type`, 160) || "application/octet-stream";
    const size = exactInteger(input.size, `Communication file ${index + 1} size`);
    return { id, path, file_name: fileName, content_type: contentType, size };
  });
}

function normalizeCreatorWorkflowNegotiation(value, firstQuoteValue) {
  const input = objectInput(value, "Negotiation");
  const firstQuote = quoteMoney(firstQuoteValue, "Creator Quotation");
  if (firstQuote === null || Number(firstQuote) <= 0) {
    throw new CreatorError("Save a valid Creator Quotation in Approach before starting Negotiation");
  }
  const negotiatedRate = quoteMoney(input.negotiated_rate, "Negotiated Rate");
  if (negotiatedRate === null) throw new CreatorError("Negotiated Rate is required");
  const decision = text(input.negotiation_decision, "Negotiation decision", 40, true)?.toLowerCase();
  if (!CREATOR_WORKFLOW_NEGOTIATION_DECISIONS.has(decision)) {
    throw new CreatorError("Invalid Negotiation decision");
  }
  const nextAction = text(input.negotiation_next_action, "Negotiation next action", 40);
  if (nextAction && !CREATOR_WORKFLOW_NEGOTIATION_ACTIONS.has(nextAction)) {
    throw new CreatorError("Invalid Negotiation next action");
  }
  if (!Array.isArray(input.negotiation_rounds) || input.negotiation_rounds.length > 50) {
    throw new CreatorError("Negotiation rounds must be a list of 50 records or fewer");
  }
  const rounds = input.negotiation_rounds.map((value, index) => {
    const round = objectInput(value, `Quotation round ${index + 2}`);
    const quotationNumber = exactInteger(round.quotation_number, "Quotation number");
    if (quotationNumber === null || Number(quotationNumber) !== index + 2) {
      throw new CreatorError("Quotation rounds must be ordered from the Second Quotation onward");
    }
    const status = text(round.status, "Quotation status", 20, true)?.toLowerCase();
    if (!CREATOR_WORKFLOW_ROUND_STATUSES.has(status)) throw new CreatorError("Invalid quotation round status");
    const price = quoteMoney(round.price, `Quotation ${quotationNumber} price`);
    if (status !== "pending" && price === null) throw new CreatorError(`Quotation ${quotationNumber} price is required`);
    return { quotation_number: Number(quotationNumber), price, status };
  });
  const acceptedRounds = rounds.filter(round => round.status === "accepted");
  if (acceptedRounds.length > 1) throw new CreatorError("Only one quotation round can be accepted");
  const acceptedNumberRaw = exactInteger(input.accepted_quotation_number, "Accepted quotation number");
  const acceptedNumber = acceptedNumberRaw === null ? null : Number(acceptedNumberRaw);
  const acceptedPrice = quoteMoney(input.accepted_quotation_price, "Accepted quotation price");
  if ((acceptedNumber === null) !== (acceptedPrice === null)) {
    throw new CreatorError("Accepted quotation number and price must be entered together");
  }
  const completed = input.negotiation_completed;
  const paymentAvailable = input.payment_available;
  if (typeof completed !== "boolean" || typeof paymentAvailable !== "boolean") {
    throw new CreatorError("Negotiation completion and Payment availability must be true or false");
  }
  const highestClosingRate = Number(firstQuote) * 0.3;
  if (decision === "above_closing_rate") {
    if (Number(negotiatedRate) <= highestClosingRate || !["send_request_to_anshul", "renegotiate"].includes(nextAction) || completed || paymentAvailable) {
      throw new CreatorError("A quotation above Our Quotation Limit must be sent for Founder approval or renegotiated");
    }
    if (acceptedRounds.length) throw new CreatorError("A quotation awaiting Founder approval cannot already be marked accepted");
    if (nextAction === "send_request_to_anshul" && acceptedNumber !== null) {
      const initialRateRequested = acceptedNumber === 1 && acceptedRounds.length === 0 && acceptedPrice === negotiatedRate;
      const requestedRound = rounds.find(round => round.quotation_number === acceptedNumber && round.status === "pending");
      const laterRoundRequested = requestedRound && requestedRound.price === acceptedPrice && acceptedPrice === negotiatedRate;
      if (!initialRateRequested && !laterRoundRequested) {
        throw new CreatorError("Founder approval must reference the quotation currently being requested");
      }
    }
  } else if (decision === "team_accepted") {
    const acceptedRound = acceptedRounds[0];
    const initialRateAccepted = acceptedNumber === 1 && acceptedRounds.length === 0 && acceptedPrice === negotiatedRate;
    const laterRoundAccepted = acceptedRound && acceptedNumber === acceptedRound.quotation_number && acceptedPrice === acceptedRound.price;
    if ((!initialRateAccepted && !laterRoundAccepted) || Number(acceptedPrice) > highestClosingRate || Number(acceptedPrice) >= 15000 ||
        nextAction !== "execution" || completed !== true || paymentAvailable) {
      throw new CreatorError("The team can accept at or below 30% of the Creator Quotation only when the deal is below INR 15,000");
    }
  } else {
    const acceptedRound = acceptedRounds[0];
    const initialRateAccepted = acceptedNumber === 1 && acceptedRounds.length === 0 && acceptedPrice === negotiatedRate;
    const laterRoundAccepted = acceptedRound && acceptedNumber === acceptedRound.quotation_number && acceptedPrice === acceptedRound.price;
    if ((!initialRateAccepted && !laterRoundAccepted) || Number(acceptedPrice) > highestClosingRate || Number(acceptedPrice) < 15000 ||
        nextAction !== "founder_confirmation" || completed || paymentAvailable) {
      throw new CreatorError("A price at or below Our Quotation Limit requires Founder confirmation only when it is INR 15,000 or more");
    }
  }
  const founderRequestWithPrice = decision === "above_closing_rate" && nextAction === "send_request_to_anshul";
  if (!["awaiting_founder_confirmation", "team_accepted"].includes(decision) && !founderRequestWithPrice && (acceptedRounds.length || acceptedNumber !== null || acceptedPrice !== null)) {
    throw new CreatorError("Accepted quotation details require an accepted quotation decision");
  }
  return {
    negotiated_rate: negotiatedRate,
    negotiation_decision: decision,
    negotiation_next_action: nextAction,
    negotiation_rounds: rounds,
    accepted_quotation_number: acceptedNumber,
    accepted_quotation_price: acceptedPrice,
    negotiation_completed: completed,
    negotiation_saved_at: new Date().toISOString(),
    payment_available: paymentAvailable
  };
}

function creatorId(value) {
  if (typeof value !== "string" || !UUID.test(value)) throw new CreatorError("Invalid creator ID");
  return value;
}

function quotationStatus(value) {
  const status = text(value, "Quotation status", 20, true)?.toLowerCase();
  if (!QUOTATION_STATUSES.has(status)) {
    throw new CreatorError("Quotation status must be Accept, Negotiate, or Decline");
  }
  return status;
}

function priceHistory(value) {
  if (!Array.isArray(value)) return [];
  return value.flatMap(entry => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const party = entry.party;
    const amount = exactDecimal(entry.amount, "Price history amount", 10, null);
    const at = optionalTime(entry.at, "Price history date");
    return NEGOTIATION_PARTIES.has(party) && amount !== null && at ? [{ party, amount, at }] : [];
  });
}

function seedPriceHistory(followup, history) {
  if (history.length || followup.quoted_price === null || followup.quoted_price === undefined) return history;
  return [{
    party: "Creator",
    amount: String(followup.quoted_price),
    at: followup.contacted_at || followup.created_at || new Date().toISOString()
  }];
}

function appendPriceHistory(followup, party, amount) {
  return [...seedPriceHistory(followup, priceHistory(followup.price_history)), {
    party,
    amount: String(amount),
    at: new Date().toISOString()
  }];
}

function latestPriceHistoryEntry(followup) {
  const history = seedPriceHistory(followup, priceHistory(followup.price_history));
  return history.at(-1) || null;
}

function pageOptions(input) {
  const offset = input.offset === undefined ? 0 : Number(input.offset);
  const limit = input.limit === undefined ? 50 : Number(input.limit);
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
    throw new CreatorError("Invalid page size or offset");
  }
  return { offset, limit };
}

function checkDb(result, context) {
  if (!result.error) return result;
  const error = result.error;
  if (error.code === "P0002") throw new CreatorError("Creator not found", 404);
  if (error.code === "23505") {
    if (context === "createProfile") throw new CreatorError("This creator profile already exists. Open it from Creator Dashboard or create work for that creator.", 409);
    if (context === "create") throw new CreatorError("This Instagram username already exists. Apply allow_repeat_influencer_campaigns.sql.tmp in Supabase to save a new campaign for this creator.", 409);
    throw new CreatorError("This Instagram username already exists", 409);
  }
  if (error.code === "23503") throw new CreatorError(context === "followup" ? "Creator not found" : "Assigned team member not found", context === "followup" ? 404 : 400);
  if (["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(error.code)) {
    if (context === "metrics") {
      throw new CreatorError("Creator metrics storage is not ready. Apply the creator metrics Supabase SQL before saving.", 503);
    }
    if (context === "quotation") {
      throw new CreatorError("Quotation decisions are not ready. Apply the quotation-status Supabase SQL before saving.", 503);
    }
    if (context === "founderPrice") {
      throw new CreatorError("Founder price storage is not ready. Apply the founder-price Supabase SQL before saving.", 503);
    }
    if (context === "negotiation") {
      throw new CreatorError("Negotiation history storage is not ready. Apply the creator negotiation Supabase SQL before saving.", 503);
    }
    if (context === "approach") {
      throw new CreatorError("Approach storage is not ready. Apply the Approach Supabase SQL before saving.", 503);
    }
    if (context === "workflowNegotiation") {
      throw new CreatorError("Creator workflow Negotiation storage is not ready. Apply the Negotiation columns Supabase SQL before saving.", 503);
    }
    if (["createProfile", "updateProfile", "listProfiles", "createWork", "listWorks", "workAssignment"].includes(context)) {
      throw new CreatorError("Creator workspace schema is incomplete. Confirm creator_profiles_and_works.sql, creator_founder_decision_workflow.sql, and creator_work_assignment_history.sql are applied in Supabase.", 503);
    }
    throw new CreatorError("Creator storage is not ready. Apply the two-table Supabase SQL before saving.", 503);
  }
  if (context === "workAssignment" && error.code === "23514" && /active team member/i.test(error.message || "")) throw new CreatorError("Select an active team member");
  if (["23502", "23514", "22P02", "22003"].includes(error.code)) throw new CreatorError("Invalid creator details");
  console.error("[creators] Database operation failed", { code: error.code || "unknown", context });
  throw new CreatorError("Could not save or load creators. Please try again.", 500);
}

async function createCreator(db, body) {
  const input = objectInput(body, "Request");
  const profile = normalizeProfile(input.profile);
  if (!Object.hasOwn(profile, "creator_team")) profile.creator_team = "SOCIAL";
  const followup = normalizeFollowup(input.followup);
  if (Object.hasOwn(profile, "total_amount_spent")) await getCreatorMetrics(db);
  if (profile.assigned_team_member_id) {
    const result = checkDb(await db.from("employee_users").select("id")
      .eq("id", profile.assigned_team_member_id).eq("is_active", true).maybeSingle(), "assignee");
    if (!result.data) throw new CreatorError("Select an active team member");
  }
  const result = checkDb(await db.rpc("create_influencer_with_followup", { p_profile: profile, p_followup: followup }), "create");
  const created = result.data;
  const savedProfile = created?.profile;
  if (savedProfile?.id && savedProfile.creator_team !== profile.creator_team) {
    const corrected = checkDb(await db.from("influencers")
      .update({ creator_team: profile.creator_team })
      .eq("id", savedProfile.id)
      .select("id, creator_team")
      .maybeSingle(), "create");
    if (!corrected.data) throw new CreatorError("Creator was saved but its team could not be assigned", 500);
    return { ...created, profile: { ...savedProfile, creator_team: corrected.data.creator_team || profile.creator_team } };
  }
  return created;
}

// New profile/work model. Legacy influencer endpoints remain available during
// rollout; these functions are the only writers for the split tables.
async function createCreatorProfile(db, body) {
  const input = objectInput(body, "Profile");
  const normalized = normalizeProfile({
    ...input,
    previously_worked: typeof input.previously_worked === "boolean" ? input.previously_worked : false,
    relationship_status: input.relationship_status || "not_worked_yet"
  });
  const duplicate = checkDb(await db.from("creator_profiles").select("id").eq("instagram_username", normalized.instagram_username).maybeSingle(), "createProfile");
  if (duplicate.data) throw new CreatorError("This creator profile already exists. Open it from Creator Dashboard or create work for that creator.", 409);
  const profile = {
    name: normalized.name,
    instagram_profile_url: normalized.instagram_profile_url,
    instagram_username: normalized.instagram_username,
    contact_number: normalized.contact_number,
    email: normalized.email,
    manager_contact_number: normalized.manager_contact_number,
    manager_email: normalized.manager_email,
    city: normalized.city,
    content_categories: normalized.content_categories,
    content_language: normalized.content_language,
    assigned_team_member_id: normalized.assigned_team_member_id,
    followers_count: normalized.followers_count,
    highest_reel_views: normalized.highest_reel_views,
    audience_location: normalized.audience_location,
    previously_worked: normalized.previously_worked,
    relationship_status: normalized.relationship_status,
    creator_team: normalized.creator_team || "SOCIAL",
    updated_at: new Date().toISOString()
  };
  if (Object.hasOwn(normalized, "total_amount_spent")) {
    profile.total_amount_spent = normalized.total_amount_spent;
    profile.ads_running_currently = normalized.ads_running_currently;
  }
  if (profile.assigned_team_member_id) {
    const assignee = checkDb(await db.from("employee_users").select("id")
      .eq("id", profile.assigned_team_member_id).eq("is_active", true).maybeSingle(), "assignee");
    if (!assignee.data) throw new CreatorError("Select an active team member");
  }
  const result = checkDb(await db.from("creator_profiles").insert(profile).select(CREATOR_PROFILE_COLUMNS).single(), "createProfile");
  return result.data;
}

async function updateCreatorProfile(db, id, body) {
  creatorId(id);
  const input = objectInput(body, "Profile");
  const normalized = normalizeProfile({
    ...input,
    previously_worked: typeof input.previously_worked === "boolean" ? input.previously_worked : false,
    relationship_status: input.relationship_status || "not_worked_yet"
  });
  const duplicate = checkDb(await db.from("creator_profiles").select("id")
    .eq("instagram_username", normalized.instagram_username).neq("id", id).maybeSingle(), "updateProfile");
  if (duplicate.data) throw new CreatorError("Another creator profile already uses this Instagram username.", 409);
  const profile = {
    name: normalized.name,
    instagram_profile_url: normalized.instagram_profile_url,
    instagram_username: normalized.instagram_username,
    contact_number: normalized.contact_number,
    email: normalized.email,
    manager_contact_number: normalized.manager_contact_number,
    manager_email: normalized.manager_email,
    city: normalized.city,
    content_categories: normalized.content_categories,
    content_language: normalized.content_language,
    assigned_team_member_id: normalized.assigned_team_member_id,
    followers_count: normalized.followers_count,
    highest_reel_views: normalized.highest_reel_views,
    audience_location: normalized.audience_location,
    previously_worked: normalized.previously_worked,
    relationship_status: normalized.relationship_status,
    creator_team: normalized.creator_team || "SOCIAL",
    updated_at: new Date().toISOString()
  };
  if (profile.assigned_team_member_id) {
    const assignee = checkDb(await db.from("employee_users").select("id")
      .eq("id", profile.assigned_team_member_id).eq("is_active", true).maybeSingle(), "assignee");
    if (!assignee.data) throw new CreatorError("Select an active team member");
  }
  const result = checkDb(await db.from("creator_profiles").update(profile).eq("id", id).select("id").maybeSingle(), "updateProfile");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  return { id, ...profile };
}

async function listCreatorProfiles(db, query = {}) {
  const { offset, limit } = pageOptions(query);
  const result = checkDb(await db.from("creator_profiles").select(CREATOR_PROFILE_COLUMNS, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1), "listProfiles");
  const profiles = result.data || [];
  const ids = profiles.map(profile => profile.id);
  if (query.summary === "1" || query.summary === "true") {
    const summaryWorks = ids.length
      ? checkDb(await db.from("creator_works").select("id, creator_profile_id, title, work_status, founder_decision, founder_decision_type, founder_offer_price, team_response_status, team_counter_price, work_data, created_at")
        .in("creator_profile_id", ids).order("created_at", { ascending: false }).order("id", { ascending: false }), "listProfiles")
      : { data: [] };
    const worksByProfile = new Map();
    for (const work of summaryWorks.data || []) {
      if (!worksByProfile.has(work.creator_profile_id)) worksByProfile.set(work.creator_profile_id, []);
      worksByProfile.get(work.creator_profile_id).push(work);
    }
    const data = profiles.map(profile => {
      const works = worksByProfile.get(profile.id) || [];
      const activeWorks = works.filter(work => !["payment_complete", "cancelled", "rejected"].includes(work.work_status));
      const workSummaries = works.map(work => {
        const data = work.work_data && typeof work.work_data === "object" ? work.work_data : {};
        return {
          id: work.id,
          title: work.title,
          work_status: work.work_status,
          created_at: work.created_at,
          founder_decision: work.founder_decision,
          founder_decision_type: work.founder_decision_type,
          founder_offer_price: work.founder_offer_price,
          team_response_status: work.team_response_status,
          team_counter_price: work.team_counter_price,
          original_quote: data.quotation ?? data.first_quote ?? null,
          negotiated_rate: data.accepted_quotation_price ?? data.negotiated_rate ?? null,
          execution_date: data.execution_date ?? data.execution_saved_at ?? null,
          payment_recorded: Boolean(data.payment_invoice_path)
        };
      });
      return {
        ...profile,
        work_count: works.length,
        works: workSummaries,
        latest_work: workSummaries[0] || null,
        latest_active_work: workSummaries.find(work => !["payment_complete", "cancelled", "rejected"].includes(work.work_status)) || null,
        has_active_work: activeWorks.length > 0,
        active_work_count: activeWorks.length
      };
    });
    return {
      data: await addCreatorAssigneeNames(db, data),
      total: result.count || 0,
      hasMore: offset + profiles.length < (result.count || 0)
    };
  }
  const worksResult = ids.length
    ? checkDb(await db.from("creator_works").select("id, creator_profile_id, title, work_status, founder_decision, founder_decision_type, founder_offer_price, team_response_status, team_counter_price, legacy_influencer_id, work_data, created_at, updated_at")
      .in("creator_profile_id", ids).order("created_at", { ascending: false }), "listProfiles")
    : { data: [] };
  const legacyIds = (worksResult.data || []).map(work => work.legacy_influencer_id).filter(Boolean);
  const legacyResult = legacyIds.length
    ? checkDb(await db.from("influencers").select("*").in("id", legacyIds), "listProfiles")
    : { data: [] };
  const legacyById = new Map((legacyResult.data || []).map(row => [row.id, row]));
  const worksByProfile = new Map();
  for (const storedWork of worksResult.data || []) {
    const legacy = legacyById.get(storedWork.legacy_influencer_id);
    const work = legacy ? {
      ...storedWork,
      work_data: legacy,
      work_status: storedWork.work_status || (legacy.quotation_status === "declined" ? "rejected"
        : legacy.payment_invoice_path ? "payment_complete"
          : legacy.execution_saved_at ? "execution_complete"
          : legacy.negotiation_completed ? "negotiation_complete"
              : legacy.approach_completed ? "approach_complete" : "not_started")
    } : storedWork;
    if (!worksByProfile.has(work.creator_profile_id)) worksByProfile.set(work.creator_profile_id, []);
    worksByProfile.get(work.creator_profile_id).push(work);
  }
  return {
    data: await addCreatorAssigneeNames(db, profiles.map(profile => {
      const works = worksByProfile.get(profile.id) || [];
      const hasActiveWork = works.some(work => !["payment_complete", "cancelled", "rejected"].includes(work.work_status));
      const activeWorkCount = works.filter(work => !["payment_complete", "cancelled", "rejected"].includes(work.work_status)).length;
      return { ...profile, works, latest_work: works[0] || null, has_active_work: hasActiveWork, active_work_count: activeWorkCount };
    })),
    total: result.count || 0,
    hasMore: offset + profiles.length < (result.count || 0)
  };
}

async function getCreatorProfile(db, id) {
  creatorId(id);
  const result = checkDb(await db.from("creator_profiles").select(CREATOR_PROFILE_COLUMNS).eq("id", id).maybeSingle(), "listProfiles");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  return (await addCreatorAssigneeNames(db, [result.data]))[0];
}

async function createCreatorWork(db, profileId, body, actorId) {
  creatorId(profileId);
  const input = objectInput(body, "Work");
  const title = text(input.title, "Work title", 160, true);
  const brief = text(input.brief, "Work brief", 4000);
  // The RPC creates a compatibility campaign row, links it to creator_works,
  // and updates relationship status in one transaction.
  const result = checkDb(await db.rpc("create_creator_work", {
    p_creator_profile_id: profileId,
    p_title: title,
    p_brief: brief,
    p_created_by: actorId || null
  }), "createWork");
  return result.data;
}

async function reassignCreatorWork(db, id, value, actorId) {
  creatorId(id);
  const input = objectInput(value, "Work assignment");
  const assigneeId = input.assigned_team_member_id == null || input.assigned_team_member_id === ""
    ? null : creatorId(input.assigned_team_member_id);
  const actor = actorId ? creatorId(actorId) : null;
  if (assigneeId) {
    const assignee = checkDb(await db.from("employee_users").select("id, designation")
      .eq("id", assigneeId).eq("is_active", true).maybeSingle(), "assignee");
    if (!isEligibleCreatorWorkAssignee(assignee.data)) {
      throw new CreatorError("Choose an active team member with a Social or Performance designation");
    }
  }
  const result = await db.rpc("reassign_creator_work", {
    p_creator_work_id: id,
    p_assigned_team_member_id: assigneeId,
    p_assigned_by: actor
  });
  if (result.error?.code === "23514" && /active team member/i.test(result.error.message || "")) throw new CreatorError("Select an active team member");
  checkDb(result, "workAssignment");
  return result.data;
}

function isEligibleCreatorWorkAssignee(employee) {
  const designation = String(employee?.designation || "").trim().toLocaleLowerCase();
  return designation === "social" || designation === "performance";
}

async function listCreatorWorks(db, profileId) {
  creatorId(profileId);
  const result = checkDb(await db.from("creator_works").select("*")
    .eq("creator_profile_id", profileId).order("created_at", { ascending: false }), "listWorks");
  const works = result.data || [];
  const legacyIds = works.map(work => work.legacy_influencer_id).filter(Boolean);
  if (!legacyIds.length) return works;
  const legacyResult = checkDb(await db.from("influencers").select("*").in("id", legacyIds), "listWorks");
  const legacyById = new Map((legacyResult.data || []).map(row => [row.id, row]));
  return works.map(work => {
    const legacy = legacyById.get(work.legacy_influencer_id);
    if (!legacy) return work;
    const status = work.work_status || (legacy.quotation_status === "declined" ? "rejected"
      : legacy.payment_invoice_path ? "payment_complete"
        : legacy.execution_saved_at ? "execution_complete"
          : legacy.negotiation_completed ? "negotiation_complete"
            : legacy.approach_completed ? "approach_complete" : "not_started");
    return {
      ...work,
      work_data: legacy,
      work_status: status,
      rejection_reason: legacy.rejection_reason || work.rejection_reason || null,
      rejected_at: legacy.rejected_at || work.rejected_at || null,
      rejection_source: legacy.rejection_source || work.rejection_source || null
    };
  });
}

async function listCreatorWorkDirectory(db, query = {}) {
  const { offset, limit } = pageOptions(query);
  const includeDetails = ["1", "true"].includes(String(query.includeDetails || "").toLowerCase());
  const result = checkDb(await db.from("creator_works")
    .select("id, creator_profile_id, title, work_status, assigned_team_member_id, founder_decision, founder_decision_type, founder_offer_price, founder_decision_note, team_response_status, team_response_by, team_response_at, team_counter_price, team_response_note, legacy_influencer_id, created_at, updated_at", { count: "exact" })
    .order("created_at", { ascending: false }).range(offset, offset + limit - 1), "listWorks");
  const works = result.data || [];
  const profileIds = [...new Set(works.map(work => work.creator_profile_id))];
  const profilesResult = profileIds.length
    ? checkDb(await db.from("creator_profiles").select(includeDetails ? "*" : "id, name, instagram_username, creator_team, assigned_team_member_id").in("id", profileIds), "listWorks")
    : { data: [] };
  const assignedProfiles = await addCreatorAssigneeNames(db, profilesResult.data || []);
  const profilesById = new Map(assignedProfiles.map(profile => [profile.id, profile]));
  const legacyIds = works.map(work => work.legacy_influencer_id).filter(Boolean);
  const legacyResult = legacyIds.length
    ? checkDb(await db.from("influencers").select(includeDetails ? "*" : "id, negotiation_decision, rejection_reason, rejected_at, rejection_source").in("id", legacyIds), "listWorks")
    : { data: [] };
  const legacyById = new Map((legacyResult.data || []).map(row => [row.id, row]));
  const responseEmployeeIds = [...new Set(works.map(work => work.team_response_by).filter(Boolean))];
  const responseEmployees = responseEmployeeIds.length
    ? checkDb(await db.from("employee_users").select("id, employee_name").in("id", responseEmployeeIds), "assignee")
    : { data: [] };
  const responseNames = new Map((responseEmployees.data || []).map(row => [row.id, row.employee_name]));
  const assignmentRows = includeDetails && works.length
    ? checkDb(await db.from("creator_work_assignment_history").select("id, creator_work_id, assigned_team_member_id, assigned_by, assigned_at, ended_at")
      .in("creator_work_id", works.map(work => work.id)).order("assigned_at", { ascending: true }), "workAssignment").data || []
    : [];
  const historyEmployeeIds = [...new Set(assignmentRows.flatMap(row => [row.assigned_team_member_id, row.assigned_by]).filter(Boolean))];
  const historyEmployees = historyEmployeeIds.length
    ? checkDb(await db.from("employee_users").select("id, employee_name").in("id", historyEmployeeIds), "assignee")
    : { data: [] };
  const historyNames = new Map((historyEmployees.data || []).map(row => [row.id, row.employee_name]));
  const assignmentsByWork = new Map();
  for (const row of assignmentRows) {
    if (!assignmentsByWork.has(row.creator_work_id)) assignmentsByWork.set(row.creator_work_id, []);
    assignmentsByWork.get(row.creator_work_id).push({
      ...row,
      assigned_team_member_name: row.assigned_team_member_id ? historyNames.get(row.assigned_team_member_id) || "Former team member" : null,
      assigned_by_name: row.assigned_by ? historyNames.get(row.assigned_by) || "Former team member" : null
    });
  }
  return {
    data: (await addCreatorAssigneeNames(db, works)).map(work => ({
      ...work,
      creator: profilesById.get(work.creator_profile_id) || null,
      negotiation_decision: legacyById.get(work.legacy_influencer_id)?.negotiation_decision || null,
      rejection_reason: legacyById.get(work.legacy_influencer_id)?.rejection_reason || null,
      rejected_at: legacyById.get(work.legacy_influencer_id)?.rejected_at || null,
      rejection_source: legacyById.get(work.legacy_influencer_id)?.rejection_source || null,
      team_response_by_name: work.team_response_by ? responseNames.get(work.team_response_by) || "Former team member" : null,
      ...(includeDetails ? { assignment_history: assignmentsByWork.get(work.id) || [] } : {}),
      ...(includeDetails ? { work_data: legacyById.get(work.legacy_influencer_id) || work.work_data || {} } : {})
    })),
    total: result.count || 0,
    hasMore: offset + works.length < (result.count || 0)
  };
}

async function listCreatorFounderDecisionQueue(db) {
  const result = checkDb(await db.from("creator_works")
    .select("id, creator_profile_id, legacy_influencer_id, assigned_team_member_id, title, work_status, founder_decision, founder_decision_type, founder_offer_price, founder_decision_note, team_response_status, team_counter_price, created_at, updated_at")
    .eq("founder_decision", "pending").order("updated_at", { ascending: false }), "listWorks");
  const works = result.data || [];
  const assignedWorks = await addCreatorAssigneeNames(db, works);
  const profileIds = [...new Set(works.map(work => work.creator_profile_id))];
  const profilesResult = profileIds.length
    ? checkDb(await db.from("creator_profiles").select("id, name, instagram_username, creator_team, assigned_team_member_id")
      .in("id", profileIds), "listWorks")
    : { data: [] };
  const creators = await addCreatorAssigneeNames(db, profilesResult.data || []);
  const creatorsById = new Map(creators.map(creator => [creator.id, creator]));
  const legacyIds = works.map(work => work.legacy_influencer_id).filter(Boolean);
  const legacyResult = legacyIds.length
    ? checkDb(await db.from("influencers").select("id, first_quote, video_total, ad_rights_total, quotation, negotiated_rate, negotiation_decision, negotiation_next_action, accepted_quotation_price, approach_remarks, approach_concept_idea, approach_concept_link, approach_script_link, approach_date, approached_via")
      .in("id", legacyIds), "listWorks")
    : { data: [] };
  const legacyById = new Map((legacyResult.data || []).map(row => [row.id, row]));
  return assignedWorks.map(work => ({
    ...work,
    creator: creatorsById.get(work.creator_profile_id) || null,
    quote: legacyById.get(work.legacy_influencer_id) || null,
    team_counter_price: work.team_counter_price ?? legacyById.get(work.legacy_influencer_id)?.accepted_quotation_price ?? legacyById.get(work.legacy_influencer_id)?.negotiated_rate ?? null,
    founder_request_reason: legacyById.get(work.legacy_influencer_id)?.negotiation_decision === "awaiting_founder_confirmation"
      ? "₹15,000+ deal"
      : legacyById.get(work.legacy_influencer_id)?.negotiation_decision === "above_closing_rate"
        ? "Above 30% limit"
        : null
  }));
}

async function decideCreatorWork(db, id, value, actorId) {
  creatorId(id);
  const input = objectInput(value, "Founder decision");
  const action = text(input.action, "Founder action", 20, true)?.toLowerCase();
  if (!["accept", "renegotiate", "reject"].includes(action)) throw new CreatorError("Choose accept, renegotiate, or reject");
  const actor = actorId ? creatorId(actorId) : null;
  const workResult = checkDb(await db.from("creator_works").select("*").eq("id", id).maybeSingle(), "listWorks");
  const work = workResult.data;
  if (!work) throw new CreatorError("Creator work not found", 404);
  if (work.founder_decision !== "pending") throw new CreatorError("This work is no longer awaiting a Founder decision", 409);
  const creator = work.legacy_influencer_id
    ? checkDb(await db.from("influencers").select("id, quotation, negotiated_rate, negotiation_decision, negotiation_rounds, accepted_quotation_number, accepted_quotation_price, quotation_status").eq("id", work.legacy_influencer_id).maybeSingle(), "workflowNegotiation").data
    : null;
  if (!creator) throw new CreatorError("Creator work details are not ready for Founder review", 409);
  if (action === "reject") {
    const reason = text(input.reason, "Rejection reason", 1000, true);
    const now = new Date().toISOString();
    const update = checkDb(await db.from("influencers").update({
      quotation_status: "declined", quotation_status_updated_at: now, rejection_reason: reason,
      rejected_at: now, rejected_by: actor, rejection_source: "founder",
      negotiation_decision: "rejected", negotiation_next_action: null, negotiation_completed: false,
      negotiation_saved_at: now, accepted_quotation_number: null, accepted_quotation_price: null, payment_available: false
    }).eq("id", creator.id).select("id").maybeSingle(), "workflowNegotiation");
    if (!update.data) throw new CreatorError("Creator not found", 404);
    return { id, action, founder_decision: "rejected", reason };
  }
  const isCounter = work.founder_decision_type === "team_counter";
  const amountInput = action === "accept" ? (isCounter ? creator.accepted_quotation_price ?? work.team_counter_price ?? creator.negotiated_rate : creator.quotation) : input.price;
  const price = quoteMoney(amountInput, "Founder-approved price");
  if (price === null) throw new CreatorError("Enter a price before sending a counter-offer");
  const now = new Date().toISOString();
  if (action === "accept" && isCounter) {
    const savedWork = checkDb(await db.from("creator_works").update({
      founder_decision: "approved", founder_decision_by: actor, founder_decision_at: now,
      founder_offer_price: price, founder_decision_note: text(input.note, "Decision note", 1000),
      team_response_status: "accepted", team_response_at: now
    }).eq("id", id).eq("founder_decision", "pending").select("id").maybeSingle(), "listWorks");
    if (!savedWork.data) throw new CreatorError("This work was already handled by another user", 409);
    checkDb(await db.from("influencers").update({
      quotation_status: "accepted", quotation_status_updated_at: now,
      accepted_quotation_price: price,
      accepted_quotation_number: creator.accepted_quotation_number ?? 1,
      negotiation_rounds: (Array.isArray(creator.negotiation_rounds) ? creator.negotiation_rounds : []).map(round =>
        Number(round?.quotation_number) === Number(creator.accepted_quotation_number) && Number(round?.price) === Number(price)
          ? { ...round, status: "accepted" }
          : round),
      negotiation_decision: "founder_confirmed", negotiation_next_action: "execution",
      negotiation_completed: true, negotiation_saved_at: now, founder_confirmed_at: now,
      founder_confirmed_by: actor, payment_available: false
    }).eq("id", creator.id).select("id").maybeSingle(), "workflowNegotiation");
    return { id, action, founder_decision: "approved", team_response_status: "accepted" };
  }
  const savedWork = checkDb(await db.from("creator_works").update({
    founder_decision: "approved", founder_decision_by: actor, founder_decision_at: now,
    founder_offer_price: price, founder_decision_note: text(input.note, "Decision note", 1000),
    team_response_status: "pending", team_counter_price: null, team_response_note: null,
    team_response_by: null, team_response_at: null
  }).eq("id", id).eq("founder_decision", "pending").select("id").maybeSingle(), "listWorks");
  if (!savedWork.data) throw new CreatorError("This work was already handled by another user", 409);
  checkDb(await db.from("influencers").update({ quotation_status: "negotiating", quotation_status_updated_at: now })
    .eq("id", creator.id).select("id").maybeSingle(), "quotation");
  return { id, action, founder_decision: "approved", founder_offer_price: price, team_response_status: "pending" };
}

async function respondToCreatorWorkOffer(db, id, value, actorId) {
  creatorId(id);
  const input = objectInput(value, "Team response");
  const action = text(input.action, "Team response", 20, true)?.toLowerCase();
  if (!["accept", "renegotiate"].includes(action)) throw new CreatorError("Choose accept or renegotiate");
  const actor = actorId ? creatorId(actorId) : null;
  const workResult = checkDb(await db.from("creator_works").select("id, legacy_influencer_id, founder_decision, founder_offer_price, team_response_status").eq("id", id).maybeSingle(), "listWorks");
  const work = workResult.data;
  if (!work) throw new CreatorError("Creator work not found", 404);
  if (work.founder_decision !== "approved" || work.team_response_status !== "pending") throw new CreatorError("This work is not awaiting a team response", 409);
  if (!work.legacy_influencer_id) throw new CreatorError("Creator work details are not ready for a response", 409);
  const note = text(input.note, "Response note", 1000);
  const now = new Date().toISOString();
  if (action === "renegotiate") {
    const price = quoteMoney(input.price, "Creator counter-price");
    if (price === null) throw new CreatorError("Enter the creator's counter-price");
    const savedWork = checkDb(await db.from("creator_works").update({
      founder_decision: "pending", founder_decision_type: "team_counter",
      team_response_status: "countered", team_counter_price: price,
      team_response_note: note, team_response_by: actor, team_response_at: now
    }).eq("id", id).eq("team_response_status", "pending").select("id").maybeSingle(), "listWorks");
    if (!savedWork.data) throw new CreatorError("This Founder offer was already answered", 409);
    return { id, action, founder_decision: "pending", team_counter_price: price };
  }
  const savedWork = checkDb(await db.from("creator_works").update({
    work_status: "negotiation_complete", founder_decision: "approved",
    team_response_status: "accepted", team_response_note: note,
    team_response_by: actor, team_response_at: now
  }).eq("id", id).eq("team_response_status", "pending").select("id").maybeSingle(), "listWorks");
  if (!savedWork.data) throw new CreatorError("This Founder offer was already answered", 409);
  checkDb(await db.from("influencers").update({
    quotation_status: "accepted", quotation_status_updated_at: now,
    accepted_quotation_price: work.founder_offer_price, accepted_quotation_number: 1,
    negotiation_decision: "founder_confirmed", negotiation_next_action: "execution",
    negotiation_completed: true, negotiation_saved_at: now, founder_confirmed_at: now,
    founder_confirmed_by: actor, payment_available: false
  }).eq("id", work.legacy_influencer_id).select("id").maybeSingle(), "workflowNegotiation");
  return { id, action, work_status: "negotiation_complete" };
}

async function getCreatorWork(db, id) {
  creatorId(id);
  const result = checkDb(await db.from("creator_works").select("*").eq("id", id).maybeSingle(), "listWorks");
  if (!result.data) throw new CreatorError("Creator work not found", 404);
  const work = result.data;
  const [assignedWork] = await addCreatorAssigneeNames(db, [work]);
  const assignmentResult = checkDb(await db.from("creator_work_assignment_history")
    .select("id, assigned_team_member_id, assigned_by, assigned_at, ended_at")
    .eq("creator_work_id", id).order("assigned_at", { ascending: true }), "workAssignment");
  const assignmentRows = assignmentResult.data || [];
  const historyEmployeeIds = [...new Set(assignmentRows.flatMap(row => [row.assigned_team_member_id, row.assigned_by]).filter(Boolean))];
  const historyEmployees = historyEmployeeIds.length
    ? checkDb(await db.from("employee_users").select("id, employee_name").in("id", historyEmployeeIds), "assignee")
    : { data: [] };
  const historyNames = new Map((historyEmployees.data || []).map(row => [row.id, row.employee_name]));
  const assignmentHistory = assignmentRows.map(row => ({
    ...row,
    assigned_team_member_name: row.assigned_team_member_id ? historyNames.get(row.assigned_team_member_id) || "Former team member" : null,
    assigned_by_name: row.assigned_by ? historyNames.get(row.assigned_by) || "Former team member" : null
  }));
  const creator = await getCreatorProfile(db, work.creator_profile_id);
  if (!work.legacy_influencer_id) return { ...assignedWork, creator, assignment_history: assignmentHistory, work_data: work.work_data || {} };
  const legacyResult = checkDb(await db.from("influencers").select("*").eq("id", work.legacy_influencer_id).maybeSingle(), "listWorks");
  const legacy = legacyResult.data;
  if (!legacy) return { ...assignedWork, creator, assignment_history: assignmentHistory, work_data: work.work_data || {} };
  const status = legacy.quotation_status === "declined" ? "rejected"
    : legacy.payment_invoice_path ? "payment_complete"
      : legacy.execution_saved_at ? "execution_complete"
        : legacy.negotiation_completed ? "negotiation_complete"
          : legacy.approach_completed ? "approach_complete" : "not_started";
  return { ...assignedWork, creator, assignment_history: assignmentHistory, work_data: legacy, work_status: status };
}

async function getCreatorWorkHistory(db, id) {
  creatorId(id);
  const selectedResult = checkDb(await db.from("creator_works").select("*").eq("id", id).maybeSingle(), "listWorks");
  if (!selectedResult.data) throw new CreatorError("Creator work not found", 404);
  const selected = selectedResult.data;
  const profileId = selected.creator_profile_id;

  const [worksResult, profileResult] = await Promise.all([
    db.from("creator_works").select("*").eq("creator_profile_id", profileId).order("created_at", { ascending: false }),
    db.from("creator_profiles").select(CREATOR_PROFILE_COLUMNS).eq("id", profileId).maybeSingle()
  ]);
  const works = checkDb(worksResult, "listWorks").data || [];
  const profile = checkDb(profileResult, "listProfiles").data;
  if (!profile) throw new CreatorError("Creator not found", 404);

  const legacyIds = works.map(work => work.legacy_influencer_id).filter(Boolean);
  const workIds = works.map(work => work.id);
  const [legacyResult, assignmentResult] = await Promise.all([
    legacyIds.length
      ? db.from("influencers").select("*").in("id", legacyIds)
      : Promise.resolve({ data: [], error: null }),
    workIds.length
      ? db.from("creator_work_assignment_history")
        .select("id, creator_work_id, assigned_team_member_id, assigned_by, assigned_at, ended_at")
        .in("creator_work_id", workIds).order("assigned_at", { ascending: true })
      : Promise.resolve({ data: [], error: null })
  ]);
  const legacyById = new Map((checkDb(legacyResult, "listWorks").data || []).map(row => [row.id, row]));
  const assignmentRows = checkDb(assignmentResult, "workAssignment").data || [];
  const assignmentsByWork = new Map();
  for (const row of assignmentRows) {
    if (!assignmentsByWork.has(row.creator_work_id)) assignmentsByWork.set(row.creator_work_id, []);
    assignmentsByWork.get(row.creator_work_id).push(row);
  }

  const employeeIds = [...new Set([
    profile.assigned_team_member_id,
    ...works.map(work => work.assigned_team_member_id),
    ...assignmentRows.flatMap(row => [row.assigned_team_member_id, row.assigned_by])
  ].filter(Boolean))];
  const employeesResult = employeeIds.length
    ? checkDb(await db.from("employee_users").select("id, employee_name").in("id", employeeIds), "assignee")
    : { data: [] };
  const employeeNames = new Map((employeesResult.data || []).map(employee => [employee.id, employee.employee_name]));
  const assignmentHistory = rows => rows.map(row => ({
    ...row,
    assigned_team_member_name: row.assigned_team_member_id ? employeeNames.get(row.assigned_team_member_id) || "Former team member" : null,
    assigned_by_name: row.assigned_by ? employeeNames.get(row.assigned_by) || "Former team member" : null
  }));
  const creator = {
    ...profile,
    assigned_team_member_name: profile.assigned_team_member_id
      ? employeeNames.get(profile.assigned_team_member_id) || null
      : null
  };
  const history = works.map(work => {
    const legacy = legacyById.get(work.legacy_influencer_id);
    const status = work.work_status || (legacy?.quotation_status === "declined" ? "rejected"
      : legacy?.payment_invoice_path ? "payment_complete"
        : legacy?.execution_saved_at ? "execution_complete"
          : legacy?.negotiation_completed ? "negotiation_complete"
            : legacy?.approach_completed ? "approach_complete" : "not_started");
    return {
      ...work,
      work_status: status,
      assigned_team_member_name: work.assigned_team_member_id
        ? employeeNames.get(work.assigned_team_member_id) || null
        : null,
      negotiation_decision: legacy?.negotiation_decision || null,
      rejection_reason: legacy?.rejection_reason || work.rejection_reason || null,
      rejected_at: legacy?.rejected_at || work.rejected_at || null,
      rejection_source: legacy?.rejection_source || work.rejection_source || null,
      assignment_history: assignmentHistory(assignmentsByWork.get(work.id) || []),
      work_data: legacy || work.work_data || {}
    };
  });
  return { selected_work_id: id, creator, works: history };
}

async function listCreatorProfileFollowups(db, profileId, query = {}) {
  creatorId(profileId);
  const { offset, limit } = pageOptions(query);

  // During the profile/work rollout, the same creator's history can be stored
  // either against creator_profile_id (new profile-level rows) or against the
  // linked legacy influencer_id (old campaign-level rows). Read both owners
  // here so the Creator List does not appear to lose history when a creator
  // has both old and new campaigns. Rows backfilled by the migration contain
  // both IDs, so deduplicate by follow-up ID before paging.
  const profileResult = checkDb(await db.from("influencer_followups").select("*")
    .eq("creator_profile_id", profileId), "listWorks");
  const worksResult = checkDb(await db.from("creator_works").select("legacy_influencer_id")
    .eq("creator_profile_id", profileId), "listWorks");
  const legacyIds = [...new Set((worksResult.data || [])
    .map(work => work.legacy_influencer_id)
    .filter(Boolean))];
  let legacyRows = [];
  if (legacyIds.length) {
    const legacyResult = checkDb(await db.from("influencer_followups").select("*")
      .in("influencer_id", legacyIds), "listWorks");
    legacyRows = legacyResult.data || [];
  }
  const byId = new Map();
  for (const row of [...(profileResult.data || []), ...legacyRows]) {
    if (row?.id && !byId.has(row.id)) byId.set(row.id, row);
  }
  const all = [...byId.values()].sort((left, right) => {
    const created = String(right.created_at || "").localeCompare(String(left.created_at || ""));
    return created || String(right.id || "").localeCompare(String(left.id || ""));
  });
  const page = all.slice(offset, offset + limit).map(row => ({
    ...row,
    quoted_price: row.quoted_price == null ? null : String(row.quoted_price),
    founder_price: row.founder_price == null ? null : String(row.founder_price),
    final_price: row.final_price == null ? null : String(row.final_price)
  }));
  return { data: page, total: all.length, hasMore: offset + page.length < all.length };
}

async function addCreatorProfileFollowup(db, profileId, value) {
  creatorId(profileId);
  const followup = normalizeFollowup(value);
  if (!followup) throw new CreatorError("Follow-up details are required");
  const profile = checkDb(await db.from("creator_profiles").select("id").eq("id", profileId).maybeSingle(), "followup");
  if (!profile.data) throw new CreatorError("Creator not found", 404);
  const priceHistory = followup.quoted_price === null ? [] : [{
    party: "Creator", amount: followup.quoted_price, at: followup.contacted_at || new Date().toISOString()
  }];
  const result = checkDb(await db.from("influencer_followups").insert({
    creator_profile_id: profileId, ...followup, price_history: priceHistory
  }).select("id, creator_profile_id, created_at").single(), "followup");
  return { ...followup, ...result.data };
}

async function deleteCreatorProfileFollowup(db, profileId, followupIdValue) {
  creatorId(profileId);
  const followupId = creatorId(followupIdValue);
  const result = checkDb(await db.from("influencer_followups").delete()
    .eq("id", followupId).eq("creator_profile_id", profileId)
    .select("id, creator_profile_id").maybeSingle(), "followup");
  if (!result.data) throw new CreatorError("Follow-up not found", 404);
  return result.data;
}

async function listCreators(db, query = {}) {
  const { offset, limit } = pageOptions(query);
  const team = query.team === undefined || query.team === "" || query.team === "all"
    ? "all"
    : creatorTeam(query.team, true);
  const rpc = team === "all" ? "list_influencers_page" : "list_influencers_page_by_team";
  const params = team === "all"
    ? { p_offset: offset, p_limit: limit }
    : { p_offset: offset, p_limit: limit, p_team: team };
  const result = checkDb(await db.rpc(rpc, params), "list");
  const page = result.data;
  if (Array.isArray(page?.data)) page.data = await addCreatorAssigneeNames(db, page.data);
  return page;
}

async function listDispatchProducts(db) {
  const result = checkDb(await db.from("product_map_items").select("component_name, db_price"), "list");
  const namesByKey = new Map();
  for (const row of result.data || []) {
    const name = typeof row?.component_name === "string" ? row.component_name.trim() : "";
    const price = Number(row?.db_price);
    if (name && Number.isFinite(price) && price >= 0 && !namesByKey.has(name.toLocaleLowerCase())) {
      namesByKey.set(name.toLocaleLowerCase(), { component_name: name, db_price: price.toFixed(2) });
    }
  }
  const products = [...namesByKey.values()];
  products.sort((left, right) => left.component_name.localeCompare(right.component_name, undefined, { sensitivity: "base" }));
  return products;
}

async function addCreatorAssigneeNames(db, creators) {
  const assigneeIds = [...new Set(creators.map(creator => creator.assigned_team_member_id).filter(Boolean))];
  if (!assigneeIds.length) return creators;
  const result = checkDb(await db.from("employee_users")
    .select("id, employee_name")
    .in("id", assigneeIds), "list");
  const names = new Map((result.data || []).map(employee => [employee.id, employee.employee_name]));
  return creators.map(creator => ({
    ...creator,
    assigned_team_member_name: creator.assigned_team_member_id
      ? names.get(creator.assigned_team_member_id) || null
      : null
  }));
}

async function getCreator(db, id) {
  creatorId(id);
  const result = checkDb(await db.from("influencers").select("*").eq("id", id).maybeSingle(), "list");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  return (await addCreatorAssigneeNames(db, [result.data]))[0];
}

async function findCreatorByInstagramUsername(db, username) {
  const normalized = typeof username === "string" ? username.trim().replace(/^@/, "").toLowerCase() : "";
  if (!/^[a-z0-9._]{1,30}$/.test(normalized)) throw new CreatorError("Invalid Instagram username");
  const result = checkDb(await db.from("influencers")
    .select("*")
    .eq("instagram_username", normalized)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle(), "lookup");
  if (!result.data) return null;
  return (await addCreatorAssigneeNames(db, [result.data]))[0];
}

function paymentAdRightsTotal(value) {
  return String(value || "").split(";").reduce((total, entry) => {
    const match = entry.match(/=(\d+(?:\.\d+)?)(?:;|$)/);
    return total + (match ? Number(match[1]) : 0);
  }, 0);
}

function creatorHistoryVideoCount(firstQuote) {
  return Array.isArray(firstQuote?.videos) ? firstQuote.videos.length : 0;
}

function creatorHistoryVideoAmount(firstQuote) {
  if (!Array.isArray(firstQuote?.videos) || !firstQuote.videos.length) return null;
  let hasAmount = false;
  const total = firstQuote.videos.reduce((sum, video) => {
    const amount = Number(video?.video_cost);
    if (!Number.isFinite(amount) || amount < 0) return sum;
    hasAmount = true;
    return sum + amount;
  }, 0);
  return hasAmount ? total : null;
}

function creatorHistoryNegotiatedAmount(record) {
  for (const value of [record.accepted_quotation_price, record.negotiated_rate, record.quotation]) {
    if (value === null || value === undefined || String(value).trim() === "") continue;
    const amount = Number(value);
    if (Number.isFinite(amount) && amount >= 0) return amount;
  }
  return null;
}

async function getCreatorHistory(db, username) {
  const normalized = typeof username === "string" ? username.trim().replace(/^@/, "").toLowerCase() : "";
  if (!/^[a-z0-9._]{1,30}$/.test(normalized)) throw new CreatorError("Invalid Instagram username");
  const result = checkDb(await db.from("influencers")
    .select("id, name, instagram_profile_url, instagram_username, previously_worked, created_at, total_amount_spent, quotation_status, approach_completed, negotiation_completed, execution_saved_at, payment_invoice_path, first_quote, video_total, ad_rights_total, quotation, negotiated_rate, accepted_quotation_price, execution_date, payment_ad_rights")
    .eq("instagram_username", normalized)
    .order("created_at", { ascending: false }), "history");
  const records = (result.data || []).map(record => {
    const paid = Boolean(record.payment_invoice_path);
    const paidVideoCount = paid ? creatorHistoryVideoCount(record.first_quote) : 0;
    const quotedVideoAmount = creatorHistoryVideoAmount(record.first_quote);
    const paidVideoAmount = paid ? (quotedVideoAmount ?? Number(record.accepted_quotation_price ?? record.quotation ?? 0)) : 0;
    const paidAdRightsAmount = paid ? paymentAdRightsTotal(record.payment_ad_rights) : 0;
    const negotiatedAmount = creatorHistoryNegotiatedAmount(record);
    const recordedSpend = Number(record.total_amount_spent);
    const hasRecordedSpend = record.total_amount_spent !== null && record.total_amount_spent !== undefined && String(record.total_amount_spent).trim() !== "" && Number.isFinite(recordedSpend);
    const paidTotalAmount = negotiatedAmount !== null
      ? negotiatedAmount + (paid ? paidAdRightsAmount : 0)
      : (paid ? (hasRecordedSpend ? recordedSpend : paidVideoAmount + paidAdRightsAmount) : 0);
    return {
      ...record,
      paid,
      paid_video_count: paidVideoCount,
      paid_video_amount: paidVideoAmount.toFixed(2),
      paid_ad_rights_amount: paidAdRightsAmount.toFixed(2),
      paid_total_amount: paidTotalAmount.toFixed(2)
    };
  });
  const paidRecords = records.filter(record => record.paid);
  const totalPaidVideoCount = paidRecords.reduce((total, record) => total + record.paid_video_count, 0);
  const totalPaidVideoAmount = paidRecords.reduce((total, record) => total + Number(record.paid_video_amount), 0);
  const totalPaidAdRightsAmount = paidRecords.reduce((total, record) => total + Number(record.paid_ad_rights_amount), 0);
  const totalPaidAmount = records.reduce((total, record) => total + Number(record.paid_total_amount), 0);
  return {
    instagram_username: normalized,
    total_records: records.length,
    paid_records: paidRecords.length,
    total_paid_video_count: totalPaidVideoCount,
    total_paid_video_amount: totalPaidVideoAmount.toFixed(2),
    total_paid_ad_rights_amount: totalPaidAdRightsAmount.toFixed(2),
    total_paid_amount: totalPaidAmount.toFixed(2),
    records
  };
}

async function updateCreator(db, id, body) {
  creatorId(id);
  const input = objectInput(body, "Request");
  const profileInput = objectInput(input.profile, "Profile");
  if (Object.hasOwn(profileInput, "total_amount_spent") || Object.hasOwn(profileInput, "ads_running_currently")) {
    throw new CreatorError("Use Update totals to change partnership totals");
  }
  const profile = normalizeProfile(profileInput);
  const current = checkDb(await db.from("influencers")
    .select("id, assigned_team_member_id, relationship_status")
    .eq("id", id)
    .maybeSingle(), "update");
  if (!current.data) throw new CreatorError("Creator not found", 404);
  if (!Object.hasOwn(profileInput, "relationship_status")) {
    profile.relationship_status = current.data.relationship_status || "previously_worked";
  }
  const assignmentChanged = (current.data.assigned_team_member_id || null) !== (profile.assigned_team_member_id || null);
  if (assignmentChanged && profile.assigned_team_member_id) {
    const assignee = checkDb(await db.from("employee_users").select("id")
      .eq("id", profile.assigned_team_member_id).eq("is_active", true).maybeSingle(), "assignee");
    if (!assignee.data) throw new CreatorError("Select an active team member");
  }
  const result = checkDb(await db.from("influencers")
    .update(profile)
    .eq("id", id)
    .select("id")
    .maybeSingle(), "update");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  return { id, ...profile };
}

async function updateCreatorApproach(db, id, value) {
  const creatorIdValue = creatorId(id);
  const approach = normalizeApproach(value);
  const communicationFiles = normalizeApproachCommunicationFiles(value?.communication_files);
  const payload = {
    ...approach,
    approach_communication_files: communicationFiles,
    approach_saved_at: new Date().toISOString(),
    approach_completed: true
  };
  const selectColumns = [
    "id", "approach_concept_idea", "approach_concept_link", "approach_script_link", "approach_remarks",
    "approach_date", "approached_via", "approach_saved_at", "approach_completed", "first_quote",
    "video_total", "ad_rights_total", "quotation"
  ];
  selectColumns.push("approach_communication_files");
  const result = checkDb(await db.from("influencers")
    .update(payload)
    .eq("id", creatorIdValue)
    .select(selectColumns.join(", "))
    .maybeSingle(), "approach");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  return result.data;
}

async function updateCreatorWorkflowNegotiation(db, id, value, actorId = null) {
  const creatorIdValue = creatorId(id);
  const current = checkDb(await db.from("influencers")
    .select("id, quotation, quotation_status, negotiation_decision")
    .eq("id", creatorIdValue)
    .maybeSingle(), "workflowNegotiation");
  if (!current.data) throw new CreatorError("Creator not found", 404);
  if (current.data.quotation_status === "declined" || current.data.negotiation_decision === "rejected") {
    throw new CreatorError("This work was already rejected. Create a new work record to restart negotiations.", 409);
  }
  const payload = normalizeCreatorWorkflowNegotiation(value, current.data.quotation);
  const actor = actorId ? creatorId(actorId) : null;
  const result = checkDb(await db.from("influencers")
    .update(payload)
    .eq("id", creatorIdValue)
    .select("id, negotiated_rate, negotiation_decision, negotiation_next_action, negotiation_rounds, accepted_quotation_number, accepted_quotation_price, negotiation_completed, negotiation_saved_at, payment_available")
    .maybeSingle(), "workflowNegotiation");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  if (payload.negotiation_decision === "team_accepted") {
    const workUpdate = checkDb(await db.from("creator_works")
      .update({ team_response_status: "accepted", team_response_by: actor, team_response_at: payload.negotiation_saved_at })
      .eq("legacy_influencer_id", creatorIdValue).select("id"), "workflowNegotiation");
    if (!(workUpdate.data || []).length) throw new CreatorError("Could not find the linked work to record the team acceptance", 404);
  }
  return result.data;
}

async function confirmCreatorWorkflowNegotiation(db, id, confirmedBy = null) {
  const creatorIdValue = creatorId(id);
  const current = checkDb(await db.from("influencers")
    .select("id, quotation, negotiated_rate, negotiation_decision, negotiation_next_action, negotiation_rounds, accepted_quotation_number, accepted_quotation_price")
    .eq("id", creatorIdValue)
    .maybeSingle(), "workflowNegotiation");
  if (!current.data) throw new CreatorError("Creator not found", 404);
  const firstQuote = quoteMoney(current.data.quotation, "Creator Quotation");
  const isFounderConfirmation = current.data.negotiation_decision === "awaiting_founder_confirmation";
  const isAnshulRequest = current.data.negotiation_decision === "above_closing_rate" && current.data.negotiation_next_action === "send_request_to_anshul";
  if (!isFounderConfirmation && !isAnshulRequest) {
    throw new CreatorError("This quotation is not awaiting Founder review", 409);
  }
  const acceptedPrice = quoteMoney(isAnshulRequest ? current.data.accepted_quotation_price ?? current.data.negotiated_rate : current.data.accepted_quotation_price, "Accepted quotation price");
  const rounds = Array.isArray(current.data.negotiation_rounds) ? current.data.negotiation_rounds : [];
  const matchedPendingRound = rounds.find(round => round?.status === "pending" && Number(round?.price) === Number(acceptedPrice));
  const acceptedNumberRaw = exactInteger(current.data.accepted_quotation_number ?? (isAnshulRequest ? matchedPendingRound?.quotation_number ?? 1 : null), "Accepted quotation number");
  const acceptedRound = rounds.find(round => round?.status === "accepted");
  const acceptedNumber = acceptedNumberRaw === null ? null : Number(acceptedNumberRaw);
  const initialRateAccepted = acceptedNumber === 1 && Number(current.data.negotiated_rate) === Number(acceptedPrice);
  const matchingRound = rounds.find(round => Number(round?.quotation_number) === acceptedNumber && Number(round?.price) === Number(acceptedPrice));
  const laterRoundAccepted = acceptedRound && Number(acceptedRound.quotation_number) === acceptedNumber && Number(acceptedRound.price) === Number(acceptedPrice);
  const laterRoundRequested = matchingRound && matchingRound.status === "pending";
  if (firstQuote === null || acceptedPrice === null || (isFounderConfirmation && (acceptedNumber === null || (!initialRateAccepted && !laterRoundAccepted) || Number(acceptedPrice) > Number(firstQuote) * 0.3 || Number(acceptedPrice) < 15000)) ||
      (isAnshulRequest && ((!initialRateAccepted && !laterRoundRequested) || Number(acceptedPrice) <= Number(firstQuote) * 0.3))) {
    throw new CreatorError("The pending quotation is invalid and cannot be confirmed");
  }
  const confirmedAt = new Date().toISOString();
  const actorId = confirmedBy ? creatorId(confirmedBy) : null;
  const payload = {
    negotiation_decision: "founder_confirmed",
    negotiation_next_action: "execution",
    negotiation_completed: true,
    negotiation_saved_at: confirmedAt,
    founder_confirmed_at: confirmedAt,
    founder_confirmed_by: actorId,
    payment_available: false,
    ...(isAnshulRequest ? {
      accepted_quotation_number: acceptedNumber,
      accepted_quotation_price: acceptedPrice,
      negotiation_rounds: rounds.map(round => Number(round?.quotation_number) === acceptedNumber && Number(round?.price) === Number(acceptedPrice)
        ? { ...round, status: "accepted" }
        : round)
    } : {})
  };
  const result = checkDb(await db.from("influencers")
    .update(payload)
    .eq("id", creatorIdValue)
    .select("id, negotiated_rate, negotiation_decision, negotiation_next_action, negotiation_rounds, accepted_quotation_number, accepted_quotation_price, negotiation_completed, negotiation_saved_at, founder_confirmed_at, founder_confirmed_by, payment_available")
    .maybeSingle(), "workflowNegotiation");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  return result.data;
}

async function rejectCreatorWorkflowNegotiation(db, id, rejectionReason, rejectedBy = null) {
  const reason = text(rejectionReason, "Rejection reason", 1000, true);
  const actorId = rejectedBy ? creatorId(rejectedBy) : null;
  const creatorIdValue = creatorId(id);
  const current = checkDb(await db.from("influencers")
    .select("id, negotiation_decision, negotiation_next_action, negotiation_rounds, accepted_quotation_number")
    .eq("id", creatorIdValue)
    .maybeSingle(), "workflowNegotiation");
  if (!current.data) throw new CreatorError("Creator not found", 404);
  const isFounderConfirmation = current.data.negotiation_decision === "awaiting_founder_confirmation";
  const isAnshulRequest = current.data.negotiation_decision === "above_closing_rate" && current.data.negotiation_next_action === "send_request_to_anshul";
  if (!isFounderConfirmation && !isAnshulRequest) throw new CreatorError("This quotation is not awaiting Founder review", 409);
  const rejectedAt = new Date().toISOString();
  const result = checkDb(await db.from("influencers")
    .update({
      quotation_status: "declined",
      quotation_status_updated_at: rejectedAt,
      rejection_reason: reason,
      rejected_at: rejectedAt,
      rejected_by: actorId,
      rejection_source: "founder",
      negotiation_decision: "rejected",
      negotiation_next_action: null,
      accepted_quotation_number: null,
      accepted_quotation_price: null,
      negotiation_completed: false,
      negotiation_saved_at: rejectedAt,
      founder_confirmed_at: null,
      payment_available: false
    })
    .eq("id", creatorIdValue)
    .select("id, quotation_status, quotation_status_updated_at, rejection_reason, rejected_at, rejected_by, rejection_source, negotiated_rate, negotiation_decision, negotiation_next_action, accepted_quotation_number, accepted_quotation_price, negotiation_completed, negotiation_saved_at, founder_confirmed_at, payment_available")
    .maybeSingle(), "workflowNegotiation");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  return result.data;
}

async function rejectCreatorNegotiation(db, id, rejectionReason, rejectedBy = null) {
  const reason = text(rejectionReason, "Rejection reason", 1000, true);
  const actorId = rejectedBy ? creatorId(rejectedBy) : null;
  const creatorIdValue = creatorId(id);
  const current = checkDb(await db.from("influencers")
    .select("id, quotation_status, negotiation_completed, negotiation_decision, execution_saved_at, payment_invoice_path")
    .eq("id", creatorIdValue)
    .maybeSingle(), "workflowNegotiation");
  if (!current.data) throw new CreatorError("Creator not found", 404);
  if (current.data.quotation_status === "declined" || current.data.negotiation_decision === "rejected") {
    throw new CreatorError("This creator has already been rejected", 409);
  }
  if (current.data.negotiation_completed || current.data.execution_saved_at || current.data.payment_invoice_path) {
    throw new CreatorError("Negotiation is already complete and cannot be rejected", 409);
  }

  const rejectedAt = new Date().toISOString();
  const result = checkDb(await db.from("influencers")
    .update({
      quotation_status: "declined",
      quotation_status_updated_at: rejectedAt,
      rejection_reason: reason,
      rejected_at: rejectedAt,
      rejected_by: actorId,
      negotiation_decision: "rejected",
      negotiation_next_action: null,
      accepted_quotation_number: null,
      accepted_quotation_price: null,
      negotiation_completed: false,
      negotiation_saved_at: rejectedAt,
      founder_confirmed_at: null,
      payment_available: false
    })
    .eq("id", creatorIdValue)
    .select("id, quotation_status, quotation_status_updated_at, rejection_reason, rejected_at, rejected_by, rejection_source, negotiated_rate, negotiation_decision, negotiation_next_action, accepted_quotation_number, accepted_quotation_price, negotiation_completed, negotiation_saved_at, founder_confirmed_at, payment_available")
    .maybeSingle(), "workflowNegotiation");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  return result.data;
}

function normalizeCreatorExecution(value, acceptedCreatorCost) {
  const input = objectInput(value, "Execution");
  if (!Array.isArray(input.products) || input.products.length < 1 || input.products.length > 50) {
    throw new CreatorError("Products to dispatch must contain between 1 and 50 rows");
  }
  const productsByName = new Map();
  for (const [index, product] of input.products.entries()) {
    const row = objectInput(product, `Product ${index + 1}`);
    const componentName = text(row.component_name, `Product ${index + 1}`, 200, true);
    const quantityRaw = exactInteger(row.quantity, `Quantity for ${componentName}`);
    const quantity = quantityRaw === null ? null : Number(quantityRaw);
    if (!quantity || quantity < 1 || quantity > 1000000) {
      throw new CreatorError(`Quantity for ${componentName} must be between 1 and 1,000,000`);
    }
    const key = componentName.toLocaleLowerCase();
    const existing = productsByName.get(key);
    productsByName.set(key, {
      component_name: existing?.component_name || componentName,
      quantity: (existing?.quantity || 0) + quantity
    });
  }
  const productCost = exactDecimal(input.product_cost, "Product Cost", 10, 9999999999.99);
  const creatorCost = exactDecimal(acceptedCreatorCost, "Accepted creator rate", 10, 9999999999.99);
  const deliveryCost = exactDecimal(input.delivery_cost, "Delivery Cost", 10, 9999999999.99);
  const advance = exactDecimal(input.advance, "Advance", 10, 9999999999.99);
  if (productCost === null || creatorCost === null || advance === null) {
    throw new CreatorError("Product Cost, Advance and the Founder-approved Creator Cost are required");
  }
  if (Number(creatorCost) > 0 && Number(advance) >= Number(creatorCost)) throw new CreatorError("Advance must be less than the Accepted Creator Rate");
  const total = (Number(productCost) + Number(creatorCost) + Number(deliveryCost || 0)).toFixed(2);
  return {
    execution_contract_path: text(input.contract_path, "Contract path", 1000, true),
    execution_contract_file_name: text(input.contract_file_name, "Contract filename", 255, true),
    execution_products: [...productsByName.values()],
    execution_tracking_link: httpUrl(input.tracking_link, "Tracking Link", false),
    execution_dispatch_date: dateOnly(input.dispatch_date, "Dispatch Date", true),
    execution_product_reached_date: dateOnly(input.product_reached_date, "Product Reached Date"),
    execution_link: httpUrl(input.execution_link, "Execution Link", false),
    execution_date: dateOnly(input.execution_date, "Execution Date"),
    execution_product_cost: productCost,
    execution_delivery_cost: deliveryCost,
    execution_advance: advance,
    execution_total_cost: total,
    execution_remaining: (Number(creatorCost) - Number(advance)).toFixed(2)
  };
}

function normalizeCreatorPayment(value) {
  const input = objectInput(value, "Payment details");
  const payment = {
    payment_contract_date: dateOnly(input.contract_date, "Date of Execution"),
    payment_terms: text(input.payment_terms, "Payment Terms", 1000),
    payment_unpaid_date: dateOnly(input.unpaid_payment_date, "Date of Payment (Unpaid)"),
    payment_invoice_path: text(input.invoice_path, "Invoice", 1000, true)
  };
  if (Object.hasOwn(input, "unpaid_amount")) {
    payment.execution_remaining = exactDecimal(input.unpaid_amount, "Unpaid Balance", 10, 9999999999.99);
  }
  return payment;
}

async function updateCreatorExecution(db, id, value) {
  const creatorIdValue = creatorId(id);
  const current = checkDb(await db.from("influencers")
    .select("*")
    .eq("id", creatorIdValue)
    .maybeSingle(), "execution");
  if (!current.data) throw new CreatorError("Creator not found", 404);
  if (!["founder_confirmed", "team_accepted"].includes(current.data.negotiation_decision) || current.data.negotiation_completed !== true) {
    throw new CreatorError("The deal must be accepted before Execution can be saved", 409);
  }
  const acceptedPrice = quoteMoney(current.data.accepted_quotation_price, "Accepted creator rate");
  const execution = normalizeCreatorExecution({
    ...value,
    contract_path: value.contract_path || current.data.execution_contract_path,
    contract_file_name: value.contract_file_name || current.data.execution_contract_file_name
  }, acceptedPrice);
  const savedAt = new Date().toISOString();
  const result = checkDb(await db.from("influencers")
    .update({ ...execution, execution_saved_at: savedAt })
    .eq("id", creatorIdValue)
    .select("id, founder_confirmed_at, execution_contract_path, execution_contract_file_name, execution_products, execution_tracking_link, execution_dispatch_date, execution_product_reached_date, execution_link, execution_date, execution_product_cost, execution_delivery_cost, execution_total_cost, execution_advance, execution_remaining, execution_saved_at")
    .maybeSingle(), "execution");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  return result.data;
}

function paymentJson(value, name) {
  try { return typeof value === "string" ? JSON.parse(value) : value; }
  catch { throw new CreatorError(`${name} must be valid JSON`); }
}

function prepareAdRightsInvoices(value, current, uploads = {}) {
  const amounts = normalizePaymentAdRights(value, current);
  if (value.ad_rights_invoice_version === undefined) {
    if (Object.keys(uploads).length || (amounts.provided && amounts.value !== (current.payment_ad_rights ?? null))) {
      throw new CreatorError("Reload Payment to save AD Rights with invoices", 409);
    }
    return { amounts, invoices: undefined };
  }
  if (value.ad_rights_invoice_version !== "1") throw new CreatorError("Unsupported AD Rights invoice version");
  const baseline = objectInput(paymentJson(value.ad_rights_baseline, "AD Rights baseline"), "AD Rights baseline");
  if (!Object.hasOwn(baseline, "amounts") || !Object.hasOwn(baseline, "invoices")) throw new CreatorError("AD Rights baseline requires amounts and invoices");
  if (baseline.amounts !== (current.payment_ad_rights ?? null) ||
      !isDeepStrictEqual(baseline.invoices ?? [], current.payment_ad_rights_invoices ?? [])) {
    throw new CreatorError("AD Rights changed; reload Payment before saving", 409);
  }
  const entries = paymentJson(value.ad_rights_entries, "AD Rights entries");
  if (!Array.isArray(entries) || entries.length > 50) throw new CreatorError("AD Rights entries must contain 50 records or fewer");
  const lockedApprovalEntries = (current.payment_ad_rights_approval || []).filter(entry => entry.status === "approved" || entry.status === "pending");
  const existing = current.payment_ad_rights_invoices;
  if (existing != null && !Array.isArray(existing)) throw new CreatorError("Invalid saved AD Rights metadata", 409);
  const legacy = (current.payment_ad_rights || "").split(";").filter(Boolean);
  for (const lockedApproval of lockedApprovalEntries) {
    let submitted = entries.find(entry => entry.entry_id?.toLowerCase() === lockedApproval.entry_id?.toLowerCase());
    if (!submitted) {
      const sameApprovedValue = item => moneyCents(item.rate, "AD Rights rate") === moneyCents(lockedApproval.rate, "AD Rights rate") && String(item.months) === String(lockedApproval.months);
      const approvalCount = lockedApprovalEntries.filter(sameApprovedValue).length;
      if (approvalCount === 1 && Array.isArray(existing) && existing.length) {
        const matchingSaved = existing.filter(sameApprovedValue);
        if (matchingSaved.length === 1) submitted = entries.find(entry => entry.entry_id?.toLowerCase() === matchingSaved[0].entry_id?.toLowerCase());
      } else if (approvalCount === 1 && (!Array.isArray(existing) || existing.length === 0)) {
        const matchingLegacy = legacy.map((item, index) => ({ item, index, match: /^(\d+(?:\.\d{1,2})?)\*(\d+)=/.exec(item) })).filter(row => row.match &&
          moneyCents(row.match[1], "AD Rights rate") === moneyCents(lockedApproval.rate, "AD Rights rate") && row.match[2] === String(lockedApproval.months));
        if (matchingLegacy.length === 1) submitted = entries.find(entry => entry.legacy_index === matchingLegacy[0].index);
      }
    }
    if (!submitted || moneyCents(submitted.rate, "AD Rights rate") !== moneyCents(lockedApproval.rate, "AD Rights rate") || String(submitted.months) !== String(lockedApproval.months)) {
      throw new CreatorError(lockedApproval.status === "pending"
        ? "AD Rights values cannot be changed while awaiting Founder approval"
        : "Founder-approved AD Rights rows cannot be removed or changed", 409);
    }
  }
  for (const savedInvoice of (existing || []).filter(entry => entry.invoice_path)) {
    let submitted = entries.find(entry => entry.entry_id?.toLowerCase() === savedInvoice.entry_id?.toLowerCase());
    if (!submitted) {
      const matchingSaved = (existing || []).filter(entry => moneyCents(entry.rate, "AD Rights rate") === moneyCents(savedInvoice.rate, "AD Rights rate") && String(entry.months) === String(savedInvoice.months));
      const matchingSubmitted = entries.filter(entry => moneyCents(entry.rate, "AD Rights rate") === moneyCents(savedInvoice.rate, "AD Rights rate") && String(entry.months) === String(savedInvoice.months));
      if (matchingSaved.length === 1 && matchingSubmitted.length === 1) submitted = matchingSubmitted[0];
    }
    if (!submitted || moneyCents(submitted.rate, "AD Rights rate") !== moneyCents(savedInvoice.rate, "AD Rights rate") || String(submitted.months) !== String(savedInvoice.months)) {
      throw new CreatorError("AD Rights rows with saved invoices cannot be removed or changed", 409);
    }
  }
  const oldRows = new Map((existing || []).map(row => [row.entry_id?.toLowerCase(), row]));
  const usedIds = new Set();
  const usedIndices = new Set();
  const invoices = entries.map(row => {
    if (typeof row.entry_id !== "string" || !UUID.test(row.entry_id)) throw new CreatorError("AD Rights entry_id must be a UUID");
    const id = row.entry_id.toLowerCase();
    if (usedIds.has(id)) throw new CreatorError("Duplicate AD Rights entry_id");
    usedIds.add(id);
    const retained = oldRows.get(id);
    const approval = (current.payment_ad_rights_approval || []).find(entry => entry.entry_id?.toLowerCase() === id);
    if (approval?.status === "approved" && (moneyCents(approval.rate, "AD Rights rate") !== moneyCents(row.rate, "AD Rights rate") || String(approval.months) !== String(row.months))) {
      throw new CreatorError("Founder-approved AD Rights values cannot be changed", 409);
    }
    let verifiedLegacy = false;
    if (Object.hasOwn(row, "legacy_index")) {
      const index = row.legacy_index;
      if ((existing != null && existing.length > 0) || !Number.isInteger(index) || index < 0 || index >= legacy.length || usedIndices.has(index)) {
        throw new CreatorError("Invalid AD Rights legacy_index");
      }
      usedIndices.add(index);
      verifiedLegacy = true;
    }
    // Never accept invoice metadata or storage paths from the request body.
    const invoice = uploads[id] || (retained?.invoice_path ? {
      path: retained.invoice_path, file_name: retained.file_name, content_type: retained.content_type
    } : null);
    if ((!invoice && !retained && !verifiedLegacy) && (uploads[id] || approval?.status === "approved")) throw new CreatorError("An invoice is required for each approved AD Rights row");
    if (uploads[id] && approval?.status !== "approved") throw new CreatorError("Founder approval is required before uploading an AD Rights invoice", 409);
    return {
      entry_id: id,
      rate: formatMoneyString(moneyCents(row.rate, "AD Rights rate")),
      months: String(BigInt(row.months)),
      invoice_path: invoice?.path || null,
      file_name: invoice?.file_name || null,
      content_type: invoice?.content_type || null
    };
  });
  if (Object.keys(uploads).some(id => !usedIds.has(id))) throw new CreatorError("Invoice upload has no matching AD Rights entry");
  for (const [savedAmounts, savedInvoices] of [[current.payment_ad_rights, existing], [amounts.value, invoices]]) {
    if (encodeURIComponent(JSON.stringify(savedInvoices ?? null)).length + encodeURIComponent(savedAmounts || "").length > 6000) {
      throw new CreatorError("AD Rights invoice metadata exceeds the save limit; use fewer rows or shorter filenames");
    }
  }
  return { amounts, invoices };
}

async function updateCreatorPayment(db, id, value, uploads = {}, outcome = {}) {
  outcome.cleanupSafe = true; // Until the write starts, these new paths cannot be referenced.
  const creatorIdValue = creatorId(id);
  const current = checkDb(await db.from("influencers")
    .select("*")
    .eq("id", creatorIdValue)
    .maybeSingle(), "payment");
  if (!current.data) throw new CreatorError("Creator not found", 404);
  if (!current.data.execution_saved_at) {
    throw new CreatorError("Execution must be saved before Payment details", 409);
  }
  if (!current.data.execution_contract_path) {
    throw new CreatorError("Execution contract must be saved before Payment details", 409);
  }
  const prepared = prepareAdRightsInvoices(value, current.data, uploads);
  const adRights = prepared.amounts;
  const payment = normalizeCreatorPayment({
    ...value,
    contract_date: current.data.execution_date || value.contract_date || current.data.payment_contract_date,
    invoice_path: value.invoice_path || current.data.payment_invoice_path
  });
  if (adRights.provided) payment.payment_ad_rights = adRights.value;
  if (prepared.invoices !== undefined) payment.payment_ad_rights_invoices = prepared.invoices;
  let update = db.from("influencers").update(payment).eq("id", creatorIdValue);
  // Exact JSONB equality, not containment: ordering and removals matter.
  for (const column of ["payment_ad_rights", "payment_ad_rights_invoices"]) {
    const baseline = current.data[column] ?? null;
    update = baseline === null ? update.is(column, null)
      : update.eq(column, column.endsWith("invoices") ? JSON.stringify(baseline) : baseline);
  }
  outcome.cleanupSafe = false;
  const result = checkDb(await update
    .select("id, execution_contract_path, execution_remaining, payment_contract_date, payment_terms, payment_unpaid_date, payment_invoice_path, payment_ad_rights, payment_ad_rights_invoices")
    .maybeSingle(), "payment");
  if (!result.data) {
    outcome.cleanupSafe = true; // A successful zero-row CAS did not attach any uploads.
    throw new CreatorError("AD Rights changed; reload Payment before saving", 409);
  }
  if (adRights.provided && (result.data.payment_ad_rights ?? null) !== adRights.value) {
    throw new CreatorError("Payment was saved, but the AD Rights value was not persisted", 500);
  }
  if (prepared.invoices !== undefined && !isDeepStrictEqual(result.data.payment_ad_rights_invoices, prepared.invoices)) {
    throw new CreatorError("Payment save returned unexpected AD Rights metadata; reload before retrying", 500);
  }
  return result.data;
}

async function getCreatorAdRightsInvoice(db, id, entryId) {
  if (typeof entryId !== "string" || !UUID.test(entryId)) throw new CreatorError("Invalid AD Rights entry id");
  const result = checkDb(await db.from("influencers").select("id, payment_ad_rights_invoices")
    .eq("id", creatorId(id)).maybeSingle(), "payment document");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  const invoice = result.data.payment_ad_rights_invoices?.find(row => row.entry_id?.toLowerCase() === entryId.toLowerCase());
  if (!invoice?.invoice_path) throw new CreatorError("AD Rights invoice not found", 404);
  return { ...invoice, path: invoice.invoice_path };
}

async function requestAdRightsApproval(db, id, value, actorId) {
  const creatorIdValue = creatorId(id);
  const input = objectInput(value, "AD Rights approval request");
  if (typeof input.entry_id !== "string" || !UUID.test(input.entry_id)) throw new CreatorError("Invalid AD Rights row");
  const rate = exactDecimal(input.rate, "AD Rights rate", 10, 9999999999.99);
  const months = exactInteger(input.months, "Number of Months");
  if (rate === null || months === null || BigInt(months) < 1n) throw new CreatorError("Enter a valid rate and number of months");
  const current = checkDb(await db.from("influencers").select("id, payment_ad_rights_approval").eq("id", creatorIdValue).maybeSingle(), "payment");
  if (!current.data) throw new CreatorError("Creator not found", 404);
  const entries = Array.isArray(current.data.payment_ad_rights_approval) ? current.data.payment_ad_rights_approval : [];
  const entryId = input.entry_id.toLowerCase();
  const prior = entries.find(item => item.entry_id?.toLowerCase() === entryId);
  if (prior?.status === "approved") throw new CreatorError("Founder-approved AD Rights values are locked", 409);
  if (prior?.status === "pending") throw new CreatorError("This AD Rights row is already awaiting Founder approval", 409);
  const rateCents = moneyCents(rate, "AD Rights rate");
  const approval = { entry_id: entryId, rate: formatMoneyString(rateCents), months, total: formatMoneyString(rateCents * BigInt(months)), status: "pending", requested_at: new Date().toISOString(), requested_by: actorId || null, decided_at: null, decided_by: null };
  const next = [...entries.filter(item => item.entry_id?.toLowerCase() !== entryId), approval];
  let update = db.from("influencers").update({ payment_ad_rights_approval: next }).eq("id", creatorIdValue);
  update = entries.length ? update.eq("payment_ad_rights_approval", JSON.stringify(entries)) : update.eq("payment_ad_rights_approval", "[]");
  const saved = checkDb(await update
    .select("id, payment_ad_rights_approval").maybeSingle(), "payment");
  if (!saved.data) throw new CreatorError("Could not save AD Rights approval request", 500);
  return saved.data;
}

async function listAdRightsApprovals(db) {
  const result = checkDb(await db.from("influencers").select("id, name, execution_link, payment_ad_rights_approval")
    .not("payment_ad_rights_approval", "is", null).order("created_at", { ascending: false }), "payment");
  return (result.data || []).flatMap(creator => (creator.payment_ad_rights_approval || [])
    .filter(entry => entry.status === "pending").map(entry => ({ ...entry, creator_id: creator.id, creator_name: creator.name, execution_link: creator.execution_link || null })));
}

async function decideAdRightsApproval(db, id, value, actorId) {
  const creatorIdValue = creatorId(id);
  const input = objectInput(value, "AD Rights decision");
  if (!UUID.test(String(input.entry_id || "")) || !["approve", "reject"].includes(input.action)) throw new CreatorError("Invalid AD Rights decision");
  const current = checkDb(await db.from("influencers").select("id, payment_ad_rights_approval").eq("id", creatorIdValue).maybeSingle(), "payment");
  if (!current.data) throw new CreatorError("Creator not found", 404);
  const entries = Array.isArray(current.data.payment_ad_rights_approval) ? current.data.payment_ad_rights_approval : [];
  const entryId = input.entry_id.toLowerCase();
  const prior = entries.find(entry => entry.entry_id?.toLowerCase() === entryId);
  if (!prior || prior.status !== "pending") throw new CreatorError("This AD Rights request is no longer pending", 409);
  const next = entries.map(entry => entry.entry_id?.toLowerCase() === entryId
    ? { ...entry, status: input.action === "approve" ? "approved" : "rejected", decided_at: new Date().toISOString(), decided_by: actorId || null }
    : entry);
  const saved = checkDb(await db.from("influencers").update({ payment_ad_rights_approval: next }).eq("id", creatorIdValue).eq("payment_ad_rights_approval", JSON.stringify(entries))
    .select("id, payment_ad_rights_approval").maybeSingle(), "payment");
  if (!saved.data) throw new CreatorError("Could not save the AD Rights decision", 500);
  return saved.data;
}

async function getCreatorPaymentDocumentPath(db, id, documentType) {
  const creatorIdValue = creatorId(id);
  const column = documentType === "contract"
    ? "execution_contract_path"
    : documentType === "invoice"
      ? "payment_invoice_path"
      : null;
  if (!column) throw new CreatorError("Payment document must be contract or invoice");
  const result = checkDb(await db.from("influencers")
    .select(`id, ${column}`)
    .eq("id", creatorIdValue)
    .maybeSingle(), "payment document");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  if (!result.data[column]) throw new CreatorError("Payment document not found", 404);
  return result.data[column];
}

async function getCreatorExecutionContractPath(db, id) {
  const creatorIdValue = creatorId(id);
  const result = checkDb(await db.from("influencers")
    .select("id, execution_contract_path")
    .eq("id", creatorIdValue)
    .maybeSingle(), "execution contract");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  if (!result.data.execution_contract_path) throw new CreatorError("Execution contract not found", 404);
  return result.data.execution_contract_path;
}

async function getCreatorApproachCommunicationFilePath(db, id, fileId) {
  const creatorIdValue = creatorId(id);
  const requestedFileId = text(fileId, "Communication file id", 80, true);
  const result = checkDb(await db.from("influencers")
    .select("id, approach_communication_files")
    .eq("id", creatorIdValue)
    .maybeSingle(), "approach communication file");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  const file = Array.isArray(result.data.approach_communication_files)
    ? result.data.approach_communication_files.find(item => item?.id === requestedFileId)
    : null;
  if (!file?.path) throw new CreatorError("Communication file not found", 404);
  return file.path;
}

async function getFounderApprovalCount(db) {
  const firstQuotes = checkDb(await db.from("creator_works")
    .select("id", { count: "exact", head: true }).eq("founder_decision", "pending"), "founder approval count");
  return Number(firstQuotes.count || 0);
}

async function deleteCreator(db, id) {
  creatorId(id);
  const result = checkDb(await db.rpc("delete_influencer_with_followups", { p_influencer_id: id }), "delete");
  return result.data;
}

async function getCreatorMetrics(db) {
  const result = checkDb(await db.rpc("get_influencer_metrics"), "metrics");
  return result.data;
}

async function updateCreatorMetrics(db, id, value) {
  creatorId(id);
  const input = objectInput(value, "Creator metrics");
  const amount = exactDecimal(input.total_amount_spent, "Total amount spent", 10, null);
  const ads = runningAds(input.ads_running_currently, true);
  if (amount === null) {
    throw new CreatorError("Enter actual amount spent and the current number of running ads");
  }
  const result = checkDb(await db.from("influencers")
    .update({ total_amount_spent: amount, ads_running_currently: Number(ads) })
    .eq("id", id)
    .select("id, total_amount_spent, ads_running_currently").maybeSingle(), "metrics");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  return { ...result.data, total_amount_spent: String(result.data.total_amount_spent) };
}

function normalizeAcceptedDetails(value) {
  const input = objectInput(value, "Accepted creator details");
  const activeAdLink = text(input.active_ad_link, "Active ad link", 500);
  if (activeAdLink) {
    let parsed;
    try { parsed = new URL(activeAdLink); } catch { throw new CreatorError("Active ad link must be a valid URL"); }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new CreatorError("Active ad link must use HTTP or HTTPS");
    }
  }
  return {
    active_ad_link: activeAdLink,
    active_domain: text(input.active_domain, "Domain", 160),
    active_language: text(input.active_language, "Language", 120),
    active_time: text(input.active_time, "Active time", 120)
  };
}

async function acceptedDetailsAvailable(db) {
  const result = checkDb(await db.from("influencers")
    .select("active_ad_link, active_domain, active_language, active_time")
    .limit(1), "acceptedDetails");
  return Array.isArray(result.data);
}

async function updateAcceptedCreatorDetails(db, id, value) {
  creatorId(id);
  const details = normalizeAcceptedDetails(value);
  const result = checkDb(await db.from("influencers")
    .update(details)
    .eq("id", id)
    .select("id, active_ad_link, active_domain, active_language, active_time")
    .maybeSingle(), "acceptedDetails");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  return result.data;
}

async function quotationStatusAvailable(db) {
  const result = checkDb(await db.from("influencers").select("quotation_status").limit(1), "quotation");
  return Array.isArray(result.data);
}

async function updateCreatorQuotationStatus(db, id, value, rejectedBy = null) {
  creatorId(id);
  const status = quotationStatus(value?.quotation_status);
  const now = new Date().toISOString();
  const reason = status === "declined" ? text(value?.rejection_reason, "Rejection reason", 1000, true) : null;
  const actorId = status === "declined" && rejectedBy ? creatorId(rejectedBy) : null;
  const result = checkDb(await db.from("influencers")
    .update({
      quotation_status: status,
      quotation_status_updated_at: now,
      rejection_reason: reason,
      rejected_at: status === "declined" ? now : null,
      rejected_by: actorId,
      rejection_source: status === "declined" ? "creator_table" : null
    })
    .eq("id", id)
    .select("id, quotation_status, quotation_status_updated_at, rejection_reason, rejected_at, rejected_by, rejection_source").maybeSingle(), "quotation");
  if (!result.data) throw new CreatorError("Creator not found", 404);
  if (status === "accepted") {
    const candidate = checkDb(await db.from("influencer_followups")
      .select("id, influencer_id, quoted_price, founder_price, contacted_at, created_at, price_history, status")
      .eq("influencer_id", id)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(), "negotiation");
    const latest = candidate.data && latestPriceHistoryEntry(candidate.data);
    if (candidate.data && latest?.party === "Creator") {
      checkDb(await db.from("influencer_followups")
        .update({ status: "completed", final_price: latest.amount, finalized_at: now })
        .eq("id", candidate.data.id)
        .eq("influencer_id", id), "negotiation");
    }
  }
  return result.data;
}

async function founderPriceAvailable(db) {
  const result = checkDb(await db.from("influencer_followups").select("founder_price").limit(1), "founderPrice");
  return Array.isArray(result.data);
}

async function teamNegotiationAvailable(db) {
  const result = checkDb(await db.from("influencer_followups")
    .select("price_history, final_price, finalized_at")
    .limit(1), "negotiation");
  return Array.isArray(result.data);
}

async function updateFollowupFounderPrice(db, creatorIdValue, followupIdValue, value) {
  const creatorIdValueChecked = creatorId(creatorIdValue);
  const followupId = creatorId(followupIdValue);
  const input = objectInput(value, "Founder price");
  const founderPrice = exactDecimal(input.founder_price, "Price from Founder", 10, null);
  const nextFollowupAt = optionalTime(input.next_followup_at, "Next follow-up");
  if (!nextFollowupAt) throw new CreatorError("Next follow-up date is required");
  const current = checkDb(await db.from("influencer_followups")
    .select("id, influencer_id, quoted_price, contacted_at, created_at, price_history")
    .eq("id", followupId)
    .eq("influencer_id", creatorIdValueChecked)
    .maybeSingle(), "negotiation");
  if (!current.data) throw new CreatorError("Follow-up not found", 404);
  const history = appendPriceHistory(current.data, "Founder", founderPrice);
  const result = checkDb(await db.from("influencer_followups")
    .update({ founder_price: founderPrice, next_followup_at: nextFollowupAt, price_history: history })
    .eq("id", followupId)
    .eq("influencer_id", creatorIdValueChecked)
    .select("id, influencer_id, founder_price, next_followup_at, price_history")
    .maybeSingle(), "negotiation");
  if (!result.data) throw new CreatorError("Follow-up not found", 404);
  return { ...result.data, founder_price: result.data.founder_price === null ? null : String(result.data.founder_price) };
}

async function listTeamNegotiations(db) {
  const followupResult = checkDb(await db.from("influencer_followups")
    .select("id, influencer_id, topic_discussed, quoted_price, founder_price, next_followup_at, contacted_at, created_at, price_history, final_price, finalized_at, status")
    .eq("status", "pending")
    .not("founder_price", "is", null)
    .order("created_at", { ascending: false }), "negotiation");
  const followups = (followupResult.data || []).filter(followup => latestPriceHistoryEntry(followup)?.party === "Founder");
  const creatorIds = [...new Set(followups.map(followup => followup.influencer_id))];
  if (!creatorIds.length) return [];
  const creatorResult = checkDb(await db.from("influencers")
    .select("id, name, instagram_username, instagram_profile_url")
    .in("id", creatorIds), "negotiation");
  const creators = new Map((creatorResult.data || []).map(creator => [creator.id, creator]));
  return followups.flatMap(followup => {
    const creator = creators.get(followup.influencer_id);
    return creator ? [{
      ...followup,
      quoted_price: followup.quoted_price === null ? null : String(followup.quoted_price),
      founder_price: followup.founder_price === null ? null : String(followup.founder_price),
      price_history: seedPriceHistory(followup, priceHistory(followup.price_history)),
      creator
    }] : [];
  });
}

async function respondToFounderOffer(db, creatorIdValue, followupIdValue, value) {
  const influencerId = creatorId(creatorIdValue);
  const followupId = creatorId(followupIdValue);
  const input = objectInput(value, "Team negotiation response");
  const action = text(input.action, "Team response", 20, true)?.toLowerCase();
  if (!["accept", "decline", "negotiate"].includes(action)) throw new CreatorError("Team response must be Accept, Decline, or Negotiate");
  const current = checkDb(await db.from("influencer_followups")
    .select("id, influencer_id, topic_discussed, quoted_price, founder_price, contacted_at, created_at, price_history, status")
    .eq("id", followupId)
    .eq("influencer_id", influencerId)
    .maybeSingle(), "negotiation");
  if (!current.data) throw new CreatorError("Follow-up not found", 404);
  if (current.data.status !== "pending" || latestPriceHistoryEntry(current.data)?.party !== "Founder") {
    throw new CreatorError("This founder offer has already been handled", 409);
  }
  const now = new Date().toISOString();
  let followupPatch;
  let creatorPatch;
  if (action === "accept") {
    followupPatch = { status: "completed", final_price: current.data.founder_price, finalized_at: now };
    creatorPatch = { quotation_status: "accepted", quotation_status_updated_at: now };
  } else if (action === "decline") {
    followupPatch = { status: "completed" };
    creatorPatch = { quotation_status: "declined", quotation_status_updated_at: now };
  } else {
    const creatorPrice = exactDecimal(input.creator_price, "Creator counter-price", 10, null);
    if (creatorPrice === null) throw new CreatorError("Creator counter-price is required to negotiate");
    followupPatch = {
      quoted_price: creatorPrice,
      price_history: appendPriceHistory(current.data, "Creator", creatorPrice)
    };
    creatorPatch = { quotation_status: "negotiating", quotation_status_updated_at: now };
  }
  const updatedFollowup = checkDb(await db.from("influencer_followups")
    .update(followupPatch)
    .eq("id", followupId)
    .eq("influencer_id", influencerId)
    .select("id, influencer_id, quoted_price, founder_price, next_followup_at, price_history, final_price, finalized_at, status")
    .maybeSingle(), "negotiation");
  const updatedCreator = checkDb(await db.from("influencers")
    .update(creatorPatch)
    .eq("id", influencerId)
    .select("id, quotation_status, quotation_status_updated_at")
    .maybeSingle(), "quotation");
  if (!updatedFollowup.data || !updatedCreator.data) throw new CreatorError("Creator not found", 404);
  return {
    followup: {
      ...updatedFollowup.data,
      quoted_price: updatedFollowup.data.quoted_price === null ? null : String(updatedFollowup.data.quoted_price),
      founder_price: updatedFollowup.data.founder_price === null ? null : String(updatedFollowup.data.founder_price),
      final_price: updatedFollowup.data.final_price === null ? null : String(updatedFollowup.data.final_price)
    },
    creator: updatedCreator.data
  };
}

async function listFollowups(db, id, query = {}) {
  creatorId(id);
  const { offset, limit } = pageOptions(query);
  const result = checkDb(await db.rpc("list_influencer_followups_page", { p_influencer_id: id, p_offset: offset, p_limit: limit }), "list");
  return result.data;
}

async function addFollowup(db, id, value) {
  creatorId(id);
  const followup = normalizeFollowup(value);
  if (!followup) throw new CreatorError("Follow-up details are required");
  const priceHistory = followup.quoted_price === null ? [] : [{
    party: "Creator",
    amount: followup.quoted_price,
    at: followup.contacted_at || new Date().toISOString()
  }];
  const result = checkDb(await db.from("influencer_followups").insert({ influencer_id: id, ...followup, price_history: priceHistory })
    .select("id, influencer_id, created_at").single(), "followup");
  return { ...followup, ...result.data };
}

async function deleteFollowup(db, creatorIdValue, followupIdValue) {
  const influencerId = creatorId(creatorIdValue);
  const followupId = creatorId(followupIdValue);
  const result = checkDb(await db.from("influencer_followups")
    .delete()
    .eq("id", followupId)
    .eq("influencer_id", influencerId)
    .select("id, influencer_id")
    .maybeSingle(), "delete");
  if (!result.data) throw new CreatorError("Follow-up not found", 404);
  return result.data;
}

module.exports = { prepareAdRightsInvoices, requestAdRightsApproval, listAdRightsApprovals, decideAdRightsApproval, getCreatorAdRightsInvoice, CreatorError, normalizeProfile, normalizeFollowup, normalizeApproach, normalizeApproachCommunicationFiles, normalizeCreatorWorkflowNegotiation, normalizeCreatorExecution, normalizeCreatorPayment, normalizePaymentAdRights, normalizeAcceptedDetails, createCreator, createCreatorProfile, updateCreatorProfile, listCreatorProfiles, getCreatorProfile, createCreatorWork, reassignCreatorWork, listCreatorWorks, listCreatorWorkDirectory, listCreatorFounderDecisionQueue, decideCreatorWork, respondToCreatorWorkOffer, getCreatorWork, getCreatorWorkHistory, listCreatorProfileFollowups, addCreatorProfileFollowup, deleteCreatorProfileFollowup, listCreators, listDispatchProducts, getCreator, findCreatorByInstagramUsername, getCreatorHistory, updateCreator, updateCreatorApproach, updateCreatorWorkflowNegotiation, confirmCreatorWorkflowNegotiation, rejectCreatorWorkflowNegotiation, rejectCreatorNegotiation, updateCreatorExecution, updateCreatorPayment, getCreatorPaymentDocumentPath, getCreatorExecutionContractPath, getCreatorApproachCommunicationFilePath, getFounderApprovalCount, deleteCreator, getCreatorMetrics, updateCreatorMetrics, acceptedDetailsAvailable, updateAcceptedCreatorDetails, quotationStatusAvailable, updateCreatorQuotationStatus, founderPriceAvailable, teamNegotiationAvailable, updateFollowupFounderPrice, listTeamNegotiations, respondToFounderOffer, listFollowups, addFollowup, deleteFollowup };
