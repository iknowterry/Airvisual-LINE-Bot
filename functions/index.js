const functions = require("firebase-functions/v1");
const axios = require("axios");

// Initialize dotenv to access variables from .env during local development
// Firebase handles environment variables slightly differently during deployment (v1 vs v2)
// but for Node 22+ local emulators, standard process.env is best practice.
require('dotenv').config();

const AIRQUALITY_APIKEY = process.env.AIRQUALITY_APIKEY;
const LINE_MESSAGING_API = process.env.LINE_MESSAGING_API;
const LINE_UID = process.env.LINE_UID;
const LINE_HEADER = {
  "Content-Type": "application/json",
  Authorization: process.env.LINE_HEADER_AUTHORIZATION
};

// Loading animation function
async function startLoading(userId) {
  try {
    await axios({
      method: "POST",
      url: "https://api.line.me/v2/bot/chat/loading/start",
      headers: {
        "Content-Type": "application/json",
        Authorization: LINE_HEADER.Authorization
      },
      data: { // Axios uses 'data' instead of 'json' for the body payload
        chatId: userId,
        loadingSeconds: 20 // Maximum 60 seconds
      }
    });
  } catch (error) {
    console.error('Loading animation error:', error.response?.data || error.message);
  }
}

exports.LineBotReply = functions.region("asia-east2").https.onRequest(async (req, res) => {
  try {
    if (req.body.events && req.body.events[0].message.type === "location") {
      const userId = req.body.events[0].source.userId;
      let replyToken = req.body.events[0].replyToken;
      let latitude = req.body.events[0].message.latitude;
      let longitude = req.body.events[0].message.longitude;

      // Start loading animation
      await startLoading(userId);

      try {
        const response = await axios({
          method: `GET`,
          url: `https://api.airvisual.com/v2/nearest_city?lat=${latitude}&lon=${longitude}&key=${AIRQUALITY_APIKEY}`,
        });

        // Axios places the JSON response inside the `.data` wrapper. 
        // The Airvisual API also returns the info inside a `data` object.
        const airvisualData = response.data.data;
        const city = airvisualData.city;
        const state = airvisualData.state;
        const country = airvisualData.country;
        const AQI = airvisualData.current.pollution.aqius;
        const temperature = airvisualData.current.weather.tp;
        const weatherIcon = airvisualData.current.weather.ic;

        var level;
        var bgColor;
        var textColor;
        var maskUrl;
        var weatherIconUrl;

        switch (weatherIcon) {
          case "01d": weatherIconUrl = "https://airvisual.com/images/01d.png"; break;
          case "01n": weatherIconUrl = "https://airvisual.com/images/01n.png"; break;
          case "02d": weatherIconUrl = "https://airvisual.com/images/02d.png"; break;
          case "02n": weatherIconUrl = "https://airvisual.com/images/02n.png"; break;
          case "03d": weatherIconUrl = "https://airvisual.com/images/03d.png"; break;
          case "03n": weatherIconUrl = "https://airvisual.com/images/03n.png"; break;
          case "04d": weatherIconUrl = "https://airvisual.com/images/04d.png"; break;
          case "09d": weatherIconUrl = "https://airvisual.com/images/09d.png"; break;
          case "10d": weatherIconUrl = "https://airvisual.com/images/10d.png"; break;
          case "10n": weatherIconUrl = "https://airvisual.com/images/10n.png"; break;
          case "11d": weatherIconUrl = "https://airvisual.com/images/11d.png"; break;
          case "13d": weatherIconUrl = "https://airvisual.com/images/13d.png"; break;
          case "50d": weatherIconUrl = "https://airvisual.com/images/50d.png"; break;
          default: weatherIconUrl = "https://airvisual.com/images/default.png"; break;
        }
        console.log(latitude, longitude, city, state, country, AQI, level);

        if (AQI < 50) {
          level = "Good";
          bgColor = "#a8e05f";
          textColor = "#718b3A";
          maskUrl = "https://ipgu.net/mask/ic-face-green.png";
        } else if (AQI < 100) {
          level = "Moderate";
          bgColor = "#fdd74b";
          textColor = "#a57f23";
          maskUrl = "https://ipgu.net/mask/ic-face-yellow.png";
        } else if (AQI < 150) {
          level = "Unhealthy for Sensitive Groups";
          bgColor = "#fe9b57";
          textColor = "#b25826";
          maskUrl = "https://ipgu.net/mask/ic-face-orange.png";
        } else if (AQI < 200) {
          level = "Unhealthy";
          bgColor = "#fe6a69";
          textColor = "#af2c3b";
          maskUrl = "https://ipgu.net/mask/ic-face-red.png";
        } else if (AQI < 300) {
          level = "Very Unhealthy";
          bgColor = "#a97abc";
          textColor = "#634675";
          maskUrl = "https://ipgu.net/mask/ic-face-purple.png";
        } else {
          level = "Hazardous";
          bgColor = "#a87383";
          textColor = "#683e51";
          maskUrl = "https://ipgu.net/mask/ic-face-purple.png";
        }

        console.log("Serving request for Location:", latitude, longitude, city, state, country, AQI, level);

        const message = {
          type: "bubble",
          header: {
            type: "box",
            layout: "horizontal",
            contents: [
              {
                type: "text",
                text: city,
                color: "#414141",
                gravity: "center",
                size: "xl",
                wrap: true,
                flex: 3
              },
              {
                type: "image",
                url: weatherIconUrl,
                size: "xs",
                flex: 1
              },
              {
                type: "text",
                text: `${temperature} °C`,
                color: "#414141",
                size: "lg",
                align: "end",
                gravity: "center",
                flex: 1
              }
            ]
          },
          body: {
            type: "box",
            layout: "vertical",
            contents: [
              {
                type: "box",
                layout: "horizontal",
                contents: [
                  {
                    type: "image",
                    url: maskUrl,
                    size: "xxl",
                    align: "start"
                  },
                  {
                    type: "text",
                    text: level,
                    wrap: true,
                    size: "xl",
                    color: textColor,
                    gravity: "center"
                  }
                ],
                margin: "xxl"
              },
              {
                type: "box",
                layout: "baseline",
                contents: [
                  {
                    type: "text",
                    text: `${AQI}`,
                    color: textColor,
                    size: "5xl",
                    align: "center"
                  },
                  {
                    type: "text",
                    text: "US AQI",
                    color: textColor,
                    size: "xs",
                    margin: "sm"
                  }
                ]
              }
            ]
          },
          styles: {
            body: {
              backgroundColor: bgColor
            }
          }
        };

        // Reply to LINE
        await axios({
          method: `POST`,
          url: `${LINE_MESSAGING_API}/reply`,
          headers: LINE_HEADER,
          data: {
            replyToken: replyToken,
            messages: [
              {
                type: "flex",
                altText: "Current AQI Report",
                contents: message
              }
            ]
          }
        });

      } catch (err) {
        console.error("Error communicating with external API:", err.response?.data || err.message);
      }
    }

    // Always return a 200 OK so LINE isn't stuck waiting
    res.status(200).send("OK");
  } catch (error) {
    console.error('Core function failed:', error);
    res.status(500).send("Internal Server Error");
  }
});
