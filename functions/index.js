const functions = require("firebase-functions/v1");
const axios = require("axios");
const crypto = require("crypto");

// Loads functions/.env for local runs; the Firebase CLI also loads it on deploy.
require("dotenv").config();

const AIRQUALITY_APIKEY = process.env.AIRQUALITY_APIKEY;
const LINE_MESSAGING_API = process.env.LINE_MESSAGING_API || "https://api.line.me/v2/bot/message";
const LINE_CHANNEL_SECRET = process.env.LINE_CHANNEL_SECRET;
const LINE_HEADER = {
  "Content-Type": "application/json",
  Authorization: process.env.LINE_HEADER_AUTHORIZATION
};

// LINE reply tokens are short-lived, so never wait long on an outside API.
const HTTP_TIMEOUT_MS = 8000;

// LINE link that opens the "share location" screen and sends the location to the current chat.
// Flex buttons can't use the `location` action (quick reply only), so the card uses this instead.
const SHARE_LOCATION_URI = "https://line.me/R/nv/location/";

// Quick reply button that opens LINE's location picker. Used only in one-on-one chats.
// LINE limits quick reply labels to 20 characters.
const locationQuickReply = (label) => ({
  items: [{ type: "action", action: { type: "location", label } }]
});

// US EPA AQI bands. `max` is inclusive.
const AQI_LEVELS = [
  {
    max: 50, level: "Good", bgColor: "#a8e05f", textColor: "#1f1f1f",
    maskUrl: "https://ipgu.net/mask/ic-face-green.png",
    advice: "Air quality is great. Enjoy your time outdoors."
  },
  {
    max: 100, level: "Moderate", bgColor: "#fdd74b", textColor: "#1f1f1f",
    maskUrl: "https://ipgu.net/mask/ic-face-yellow.png",
    advice: "Air is acceptable. Unusually sensitive people should limit long outdoor activity."
  },
  {
    max: 150, level: "Unhealthy for Sensitive Groups", bgColor: "#fe9b57", textColor: "#1f1f1f",
    maskUrl: "https://ipgu.net/mask/ic-face-orange.png",
    advice: "Children, older adults and people with asthma should reduce time outdoors."
  },
  {
    max: 200, level: "Unhealthy", bgColor: "#fe6a69", textColor: "#1f1f1f",
    maskUrl: "https://ipgu.net/mask/ic-face-red.png",
    advice: "Wear an N95 mask outdoors and keep windows closed. Run an air purifier if you have one."
  },
  {
    max: 300, level: "Very Unhealthy", bgColor: "#a97abc", textColor: "#ffffff",
    maskUrl: "https://ipgu.net/mask/ic-face-purple.png",
    advice: "Avoid outdoor activity. Wear an N95 mask if you must go out."
  },
  {
    max: Infinity, level: "Hazardous", bgColor: "#a87383", textColor: "#ffffff",
    maskUrl: "https://ipgu.net/mask/ic-face-purple.png",
    advice: "Health alert: stay indoors with windows closed and an air purifier running."
  }
];

// Text in each supported language. `levels` and `advice` follow the order of AQI_LEVELS.
// Users whose LINE app is set to Thai get Thai; everyone else gets English.
const TEXT = {
  en: {
    levels: AQI_LEVELS.map((band) => band.level),
    advice: AQI_LEVELS.map((band) => band.advice),
    updated: "Updated",
    checkLocation: "📍 Check your location",
    share: "Share",
    shareText: (city, aqi, level, advice) => `Air quality in ${city}: US AQI ${aqi} (${level}). ${advice}`,
    prompt: "Send me your location and I'll check the air quality there.",
    sendLocation: "📍 Send location",
    error: "Sorry, I couldn't get air quality for that spot right now. Please try again in a moment.",
    retryLocation: "📍 Check location"
  },
  th: {
    levels: ["ดี", "ปานกลาง", "เริ่มมีผลต่อกลุ่มเสี่ยง", "มีผลต่อสุขภาพ", "มีผลต่อสุขภาพมาก", "อันตราย"],
    advice: [
      "คุณภาพอากาศดี ทำกิจกรรมกลางแจ้งได้ตามปกติ",
      "คุณภาพอากาศพอใช้ ผู้ที่ไวต่อมลพิษควรลดกิจกรรมกลางแจ้งที่ใช้เวลานาน",
      "เด็ก ผู้สูงอายุ และผู้ป่วยโรคหอบหืด ควรลดเวลาอยู่กลางแจ้ง",
      "ควรสวมหน้ากาก N95 เมื่ออยู่กลางแจ้ง ปิดหน้าต่าง และเปิดเครื่องฟอกอากาศถ้ามี",
      "หลีกเลี่ยงกิจกรรมกลางแจ้ง ถ้าจำเป็นต้องออกไปข้างนอกควรสวมหน้ากาก N95",
      "เตือนภัยสุขภาพ: อยู่ในอาคาร ปิดหน้าต่าง และเปิดเครื่องฟอกอากาศ"
    ],
    updated: "อัปเดต",
    checkLocation: "📍 เช็กตำแหน่งของคุณ",
    share: "แชร์",
    shareText: (city, aqi, level, advice) => `คุณภาพอากาศที่ ${city}: US AQI ${aqi} (${level}) ${advice}`,
    prompt: "ส่งตำแหน่งของคุณมา แล้วจะบอกคุณภาพอากาศตรงนั้นให้",
    sendLocation: "📍 ส่งตำแหน่ง",
    error: "ขออภัย ตอนนี้ดึงข้อมูลคุณภาพอากาศของตำแหน่งนี้ไม่ได้ ลองใหม่อีกครั้งนะ",
    retryLocation: "📍 เช็กตำแหน่ง"
  }
};

const POLLUTANT_NAMES = { p2: "PM2.5", p1: "PM10", o3: "Ozone", n2: "NO₂", s2: "SO₂", co: "CO" };

// AirVisual weather codes ("01d", "10n", ...) mapped to emoji. Emoji always render in LINE,
// unlike the remote icon images, which failed to load.
const WEATHER_EMOJI = {
  "01d": "☀️", "01n": "🌙", "02": "⛅", "03": "☁️", "04": "☁️",
  "09": "🌧️", "10": "🌦️", "11": "⛈️", "13": "❄️", "50": "🌫️"
};

function getAqiLevel(aqi) {
  return AQI_LEVELS.find((band) => aqi <= band.max);
}

function getWeatherEmoji(code = "") {
  return WEATHER_EMOJI[code] || WEATHER_EMOJI[code.slice(0, 2)] || "🌡️";
}

function formatTime(isoTimestamp) {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" });
}

// Checks that a request really came from LINE.
function isValidSignature(req) {
  if (!LINE_CHANNEL_SECRET) {
    // Only the local emulator may run without a secret; deployed functions reject everything.
    if (process.env.FUNCTIONS_EMULATOR === "true") {
      console.warn("LINE_CHANNEL_SECRET is not set: skipping signature check in the emulator.");
      return true;
    }
    console.error("LINE_CHANNEL_SECRET is not set: rejecting request.");
    return false;
  }
  const signature = req.get("x-line-signature");
  if (!signature || !req.rawBody) return false;
  const expected = crypto.createHmac("sha256", LINE_CHANNEL_SECRET).update(req.rawBody).digest();
  const received = Buffer.from(signature, "base64");
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

async function startLoading(source) {
  // The loading animation only works in one-on-one chats.
  if (source?.type !== "user") return;
  try {
    await axios.post(
      "https://api.line.me/v2/bot/chat/loading/start",
      { chatId: source.userId, loadingSeconds: 20 },
      { headers: LINE_HEADER, timeout: HTTP_TIMEOUT_MS }
    );
  } catch (error) {
    console.error("Loading animation error:", error.response?.data || error.message);
  }
}

// Picks "th" or "en" from the user's LINE app language. The profile only works for users
// who added the bot as a friend, and may leave out `language`; anything else falls back to English.
async function getLanguage(source) {
  if (!source?.userId) return "en";
  try {
    const response = await axios.get(`https://api.line.me/v2/bot/profile/${encodeURIComponent(source.userId)}`, {
      headers: LINE_HEADER,
      timeout: HTTP_TIMEOUT_MS
    });
    return response.data?.language?.toLowerCase().startsWith("th") ? "th" : "en";
  } catch (error) {
    console.warn("Profile lookup failed, using English:", error.response?.status || error.message);
    return "en";
  }
}

async function reply(replyToken, messages) {
  await axios.post(
    `${LINE_MESSAGING_API}/reply`,
    { replyToken, messages },
    { headers: LINE_HEADER, timeout: HTTP_TIMEOUT_MS }
  );
}

async function fetchNearestCity(latitude, longitude) {
  const response = await axios.get("https://api.airvisual.com/v2/nearest_city", {
    params: { lat: latitude, lon: longitude, key: AIRQUALITY_APIKEY },
    timeout: HTTP_TIMEOUT_MS
  });
  return response.data.data;
}

function buildAqiMessage(data, lang = "en") {
  const t = TEXT[lang] || TEXT.en;
  const { city, state, country } = data;
  const aqi = data.current.pollution.aqius;
  const pollutant = POLLUTANT_NAMES[data.current.pollution.mainus] || "";
  const { tp: temperature, hu: humidity, ws: wind, ic: weatherCode } = data.current.weather;
  const band = getAqiLevel(aqi);
  const bandIndex = AQI_LEVELS.indexOf(band);
  const level = t.levels[bandIndex];
  const advice = t.advice[bandIndex];
  const updated = formatTime(data.current.pollution.ts);

  const subtitle = [state, country].filter((part) => part && part !== city).join(", ");
  const summary = `${city} · AQI ${aqi} · ${level}`;
  const shareText = t.shareText(city, aqi, level, advice);
  const details = [pollutant, `💧${humidity}%`, `💨${wind} m/s`].filter(Boolean).join(" · ");

  // The whole card takes the AQI color. Secondary text and lines reuse the text color with
  // transparency (#RRGGBBAA), so they stay readable on every band, light or dark.
  const text = band.textColor;
  const muted = `${text}b3`;
  const faint = `${text}40`;
  // Flex buttons have a fixed, large font, so the footer uses small tappable text instead.
  // The padded box keeps the tap area comfortable even though the label is small.
  const textLink = (label, uri) => ({
    type: "box",
    layout: "vertical",
    flex: 0,
    paddingAll: "8px",
    action: { type: "uri", label, uri },
    contents: [{ type: "text", text: label, size: "sm", color: muted, weight: "bold" }]
  });

  const bubble = {
    type: "bubble",
    styles: {
      body: { backgroundColor: band.bgColor },
      footer: { backgroundColor: band.bgColor, separator: true, separatorColor: faint }
    },
    body: {
      type: "box",
      layout: "vertical",
      paddingAll: "20px",
      contents: [
        {
          type: "box",
          layout: "horizontal",
          alignItems: "center",
          contents: [
            {
              type: "box",
              layout: "vertical",
              flex: 1,
              contents: [
                { type: "text", text: city, weight: "bold", size: "xl", color: text, wrap: true },
                ...(subtitle ? [{ type: "text", text: subtitle, size: "xs", color: muted, wrap: true }] : [])
              ]
            },
            {
              type: "text",
              text: `${getWeatherEmoji(weatherCode)} ${temperature}°C`,
              size: "lg",
              color: text,
              flex: 0,
              margin: "md"
            }
          ]
        },
        {
          type: "box",
          layout: "horizontal",
          margin: "xl",
          alignItems: "center",
          contents: [
            { type: "image", url: band.maskUrl, size: "80px", flex: 0 },
            {
              type: "box",
              layout: "vertical",
              paddingStart: "16px",
              contents: [
                { type: "text", text: `${aqi}`, size: "5xl", weight: "bold", color: text },
                { type: "text", text: `US AQI · ${level}`, size: "sm", weight: "bold", color: text, wrap: true }
              ]
            }
          ]
        },
        { type: "text", text: advice, size: "sm", color: text, wrap: true, margin: "xl" },
        { type: "separator", margin: "lg", color: faint },
        {
          type: "box",
          layout: "horizontal",
          margin: "md",
          contents: [
            { type: "text", text: details, size: "xxs", color: muted, flex: 3, wrap: true },
            ...(updated
              ? [{ type: "text", text: `${t.updated} ${updated}`, size: "xxs", color: muted, align: "end", flex: 2 }]
              : [])
          ]
        }
      ]
    },
    footer: {
      type: "box",
      layout: "horizontal",
      justifyContent: "center",
      alignItems: "center",
      spacing: "md",
      paddingAll: "6px",
      contents: [
        textLink(t.checkLocation, SHARE_LOCATION_URI),
        { type: "text", text: "·", size: "sm", color: muted, flex: 0 },
        textLink(t.share, `https://line.me/R/share?text=${encodeURIComponent(shareText)}`)
      ]
    }
  };

  return {
    type: "flex",
    altText: summary,
    contents: bubble
  };
}

async function handleLocation(event) {
  const { latitude, longitude } = event.message;
  // Start the language lookup right away; it never throws, so the error reply can use it too.
  const langPromise = getLanguage(event.source);
  try {
    const [data, lang] = await Promise.all([
      fetchNearestCity(latitude, longitude),
      langPromise,
      startLoading(event.source)
    ]);
    const message = buildAqiMessage(data, lang);
    console.log("Serving AQI:", latitude, longitude, data.city, data.current.pollution.aqius);
    await reply(event.replyToken, [message]);
  } catch (error) {
    console.error("AQI request failed:", error.response?.data || error.message);
    try {
      const t = TEXT[await langPromise];
      await reply(event.replyToken, [{
        type: "text",
        text: t.error,
        ...(event.source?.type === "user" ? { quickReply: locationQuickReply(t.retryLocation) } : {})
      }]);
    } catch (replyError) {
      console.error("Fallback reply failed:", replyError.response?.data || replyError.message);
    }
  }
}

async function handlePrompt(event) {
  try {
    const t = TEXT[await getLanguage(event.source)];
    await reply(event.replyToken, [{
      type: "text",
      text: t.prompt,
      quickReply: locationQuickReply(t.sendLocation)
    }]);
  } catch (error) {
    console.error("Prompt reply failed:", error.response?.data || error.message);
  }
}

async function handleEvent(event) {
  if (event.type === "message" && event.message?.type === "location") {
    return handleLocation(event);
  }
  // In one-on-one chats, answer other messages and new friends with a "send location" button.
  // Groups and rooms only get a reply when someone shares a location, so the bot never spams them.
  if ((event.type === "message" || event.type === "follow") && event.replyToken && event.source?.type === "user") {
    return handlePrompt(event);
  }
}

exports.LineBotReply = functions.region("asia-east2").https.onRequest(async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).send("Method Not Allowed");
    return;
  }
  if (!isValidSignature(req)) {
    res.status(401).send("Invalid signature");
    return;
  }

  const events = Array.isArray(req.body?.events) ? req.body.events : [];
  // Each handler catches its own errors, so one bad event can't block the others.
  await Promise.allSettled(events.map(handleEvent));

  // Always return 200 so LINE doesn't retry or flag the webhook.
  res.status(200).send("OK");
});

// Exposed for local tests.
exports._internal = { buildAqiMessage, getAqiLevel, getLanguage, getWeatherEmoji, isValidSignature, TEXT };
