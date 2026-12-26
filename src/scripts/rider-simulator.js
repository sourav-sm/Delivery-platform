
import "dotenv/config";

const API_URL = "http://localhost:3000/api/riders";

const riders = [
  {
    id: "rider_001",
    token: process.env.RIDER_1_TOKEN,
    latitude: 18.5920,
    longitude: 73.7395,
  },
  {
    id: "rider_002",
    token: process.env.RIDER_2_TOKEN,
    latitude: 18.5921,
    longitude: 73.7396,
  },
];

const sendLocation = async (rider) => {
  try {
    const response = await fetch(
      `${API_URL}/${rider.id}/location`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rider.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          latitude: rider.latitude,
          longitude: rider.longitude,
        }),
      }
    );

    const result = await response.json();

    if (!response.ok) {
      console.error(
        `${rider.id}:`,
        result.message
      );
      return;
    }

    console.log(
      `${rider.id}: Location updated successfully`
    );
  } catch (error) {
    console.error(
      `${rider.id}:`,
      error.message
    );
  }
};

console.log("Rider location simulator started");

const pingAllRiders = async () => {
  await Promise.all(riders.map(sendLocation));
};

await pingAllRiders();

setInterval(pingAllRiders, 5000);
