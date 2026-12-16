# AirVisual LINE Bot

A LINE bot running on Firebase Cloud Functions that responds with real-time Air Quality Index (AQI) reports when users send their location. It integrates the [AirVisual API](https://www.iqair.com/air-pollution-data-api) and the [LINE Messaging API](https://developers.line.biz/en/docs/messaging-api/).

## Features
- Receive user location via LINE.
- Fetch the nearest city's AQI and Weather using AirVisual.
- Returns a Flex Message card with the AQI level, a health tip, main pollutant, humidity, wind and update time.
- Adds "Check your location" and "Share" buttons to the card, and prompts users who send text in one-on-one chats to share their location.
- Replies in Thai to users whose LINE app is set to Thai, and in English to everyone else.
- Verifies the `x-line-signature` header so only LINE can call the webhook.

## Prerequisites
- [Node.js](https://nodejs.org/) (v22 or higher)
- [Firebase CLI](https://firebase.google.com/docs/cli)
- An active LINE Developer Account / Messaging API Channel.
- An AirVisual API Key.

## Installation

1. Clone this repository:
```bash
git clone https://github.com/iknowterry/Airvisual-LINE-Bot.git
cd Airvisual-LINE-Bot
```

2. Navigate to the `functions` directory and install dependencies:
```bash
cd functions
npm install
```

## Configuration

1. Copy the sample environment file:
```bash
cp .env.example .env
```

2. Open the `.env` file and fill in your credentials:
```env
AIRQUALITY_APIKEY="your-airvisual-api-key"
LINE_MESSAGING_API="https://api.line.me/v2/bot/message"
LINE_HEADER_AUTHORIZATION="Bearer your-line-channel-access-token"
LINE_CHANNEL_SECRET="your-line-channel-secret" # Basic settings tab in LINE Developers Console
```

*Note: Your `.env` file is excluded from Git tracking to protect your sensitive data.*

## Deployment

Deploy your function to Firebase:
```bash
firebase deploy --only functions
```

After deployment, take the generated Function URL (e.g., `https://asia-east2-yourproject.cloudfunctions.net/LineBotReply`) and paste it into the **Webhook URL** setting in your LINE Developers Console. Verify it, and enable **Use webhook**.

## How to Use
1. Add the bot as a friend on LINE.
2. In the chat room, click the "+" menu and send your current **Location**.
3. The bot will reply with a card showing the city, temperature, AQI level and a health tip. Tap **Check your location** to refresh, or **Share** to send the result to friends.

## Author
- **iKnowTerry** (<gm@terry.gg>)
- Website: [iknowterry.com](https://iknowterry.com)
- Medium: [@iknowterry](https://medium.com/@iknowterry)

## License
[MIT License](LICENSE)
