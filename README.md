# SkyCast | Weather Dashboard

**Live demo:** [atmosvanta.vercel.app](https://atmosvanta.vercel.app)


A responsive weather dashboard built with Java 17, Spring Boot 3.5 and HTML, CSS and JavaScript modules. Search a city to see live conditions, forecasts, air quality, maps, nearby cities and official weather alerts. Open-Meteo provides forecasts and current conditions without an API key.

## Install SkyCast as an app

Open the live demo in Chrome or Edge on Windows or Chrome on Android. Choose **Install SkyCast** and approve the browser installation prompt, or use the browser's Install app / Add to home screen menu. On iPhone, open SkyCast in Safari and use Share → Add to Home Screen. Browser support varies.

SkyCast opens in its own standalone window with an app icon. It requires an internet connection for live weather and official warnings. An offline screen is available after the first successful visit; no stale weather or warning responses are cached by the service worker. Notifications still require separate opt-in and the app to be open.

## Technology stack

| Category | Technology |
| --- | --- |
| Frontend | HTML5, CSS3, JavaScript (ES modules) |
| Backend | Java 17, Spring Boot 3.5 |
| Build | Maven |
| Weather and air quality | Open-Meteo, optional OpenWeatherMap |
| Location | Browser Geolocation API, BigDataCloud |
| Maps | Leaflet.js, OpenStreetMap |
| Nearby cities | GeoNames |
| Weather alerts | US National Weather Service, NDMA SACHET |
| Testing | JUnit, Spring Test, Node.js test runner |
| Version control | Git, GitHub |
| Storage | Browser localStorage for favorites and preferences |

## Features

- Search current weather by city, town, postal code or smaller neighbourhood (for example, Gachibowli)
- Temperature, feels-like, humidity, wind speed and conditions
- Weather icons for current conditions and forecasts
- Seven-day forecast and next-24-hour temperature and rain-probability charts
- Live conditions for four nearby cities, ranked by distance from the selected location
- Interactive OpenStreetMap with animated city navigation and a device-location marker with reported accuracy radius
- Theme toggle, loading states and clear provider error messages
- Browser location detection, with a location button and automatic loading when permission has already been granted
- City suggestions with keyboard navigation and saved favorite locations
- Weather-dependent background colors and a Celsius/Fahrenheit switch
- US air quality index and particulate readings for the selected location
- Search suggestions for cities, towns and postal codes covered by Open-Meteo
- Five-minute weather caching, retry controls and forecast fetch timestamps
- Daily rain probability meters and hourly rain charts
- Official US alerts from the National Weather Service, refreshed every five minutes
- Live India weather warnings from the official SACHET CAP feed, matched by area name
- Prominent weather-alert panel with severity labels, separate no-warning/unavailable states, and official source links
- Opt-in browser notifications for active official warnings while the dashboard is open; repeated warnings are deduplicated locally. Permissions and browser support vary, and background push when the app is closed is not supported.
- WMO warning links for other locations
- OpenWeatherMap current-weather API key stays on the server and is never sent to the browser

Favorites and the temperature unit are saved in browser storage. Location access
requires browser permission and a secure context such as localhost or HTTPS.
After using the location button, the app can reload your location automatically
when browser permission remains granted. BigDataCloud resolves fresh device
coordinates to the available neighborhood, city, region and country in the browser. If that lookup fails, the dashboard
uses “Current location” and still loads weather when available.
Typed searches resolve the selected place before requesting current conditions, forecasts, air quality and nearby readings by its coordinates. Selected suggestions, favorites and device coordinates use Open-Meteo for current
conditions and forecasts. Air quality is provided by Open-Meteo.

OpenWeatherMap current conditions are optional. Without a configured key, the app
uses Open-Meteo automatically. The REST API also falls back to Open-Meteo if OpenWeatherMap is unconfigured, unavailable or returns incomplete data. Missing temperatures are shown as unavailable, never as zero. Geocoding, forecasts and air quality use Open-Meteo.
Map tiles come from OpenStreetMap. Live US alerts use weather.gov through Spring
Boot. India warnings use the public NDMA SACHET feed, which carries weather
warnings from IMD and state authorities. No additional API key is required.
The dashboard checks active English-language weather CAP messages matching
available area names and refreshes every five minutes. Matching is approximate,
and the public feed may omit warnings or use different place names. Consult
https://sachet.ndma.gov.in/ and https://mausam.imd.gov.in/ for official updates.
Alert coverage is limited and should not be your only source of emergency information.

Nearby city names and coordinates are derived from the [GeoNames](https://www.geonames.org/)
cities15000 dataset, used under its [CC BY license](https://www.geonames.org/export/).
The bundled data contains cities with at least 100,000 residents. Results are
limited to 300 km, and exclude the selected city and its immediate 10 km area
when the selected location matches a city in the dataset.
Current conditions come from Open-Meteo. Dataset coverage and names may vary.

The browser caches successful requests for five minutes, with shorter periods
for alert and provider checks. The server also caches current weather readings
for five minutes. Failed forecast responses can be retried.

## Project structure

```
weather-app/
├── pom.xml
├── README.md
├── .gitignore
├── secrets.properties.example
└── src/main/
    ├── java/com/example/weather/
    │   ├── WeatherApplication.java
    │   ├── controller/WeatherController.java
    │   ├── service/WeatherService.java
    │   ├── model/WeatherResponse.java
    │   └── exception/
    │       ├── WeatherException.java
    │       └── GlobalExceptionHandler.java
    └── resources/
        ├── application.properties
        └── static/
            ├── index.html
            ├── css/
            │   └── style.css
            ├── js/
            │   └── script.js
            └── images/
```

## Prerequisites

- JDK 17 or newer (`java -version`)
- Maven 3.6.3 or newer (`mvn -version`)
- An optional OpenWeatherMap API key

## Tests

From the project directory, run

```powershell
mvn test
npm test
```

The Java tests cover the weather endpoints and coordinate validation. The
JavaScript tests cover caching, fallback, place formatting and dashboard rendering.
Node.js is only needed to run the JavaScript tests. Both suites run automatically on pushes and pull requests using the GitHub Actions workflow in .github/workflows/tests.yml. Regression tests cover same-name cities, provider fallback, missing temperature, and invalid coordinates.

## Get an API key

1. Sign up at https://home.openweathermap.org/users/sign_up and verify your email.
2. Copy your key from https://home.openweathermap.org/api_keys.
3. A new key can take up to a couple of hours to activate. Until then, the API returns 401.

## Configure the key

Use **one** of these options.

**Option A: local file (easiest).** Copy `secrets.properties.example` to `secrets.properties` in the project root and set your key:

```properties
OPENWEATHER_API_KEY=your_api_key
```

`secrets.properties` is git-ignored.

**Option B: environment variable.**

```bash
# macOS / Linux
export OPENWEATHER_API_KEY=your_api_key

# Windows PowerShell
$env:OPENWEATHER_API_KEY="your_api_key"

# Windows Command Prompt
set OPENWEATHER_API_KEY=your_api_key
```

## Run

From the project root:

```bash
mvn spring-boot:run
```

Open http://localhost:8080.

Spring Boot serves `index.html` from the static resource root, with the stylesheet and script available at `/css/style.css` and `/js/script.js`.

Or build and run the JAR:

```bash
mvn clean package
java -jar target/weather-app.jar
```

## REST API

`GET /api/weather?city=London`

```json
{
  "city": "London",
  "country": "GB",
  "temperature": 8.4,
  "feelsLike": 6.1,
  "humidity": 81,
  "windSpeed": 14.8,
  "condition": "Clouds",
  "description": "overcast clouds",
  "icon": "04d",
  "source": "OpenWeatherMap",
  "weatherCode": null
}
```

The provider is identified by source. Open-Meteo responses also include a WMO weatherCode. Optional measurements can be null when unavailable. For an already selected place, use GET /api/weather?city=Mumbai&latitude=19.07&longitude=72.87&country=IN to avoid ambiguous names. Temperatures are in °C and wind speed is in km/h. Errors return `{"error": "message"}`.

## Error handling

| Situation | HTTP status | Message |
|---|---|---|
| Empty or missing city | 400 | Please enter a city name. |
| Unknown city | 404 | City not found. Check the spelling and try again. |
| API key not configured | 200 if fallback succeeds | Current weather from Open-Meteo. |
| API key invalid or inactive | 200 if fallback succeeds | Current weather from Open-Meteo. |
| Rate limit reached | 429 | Too many requests. Please try again in a minute. |
| Both providers unavailable or incomplete | 502 | Weather provider unavailable or returned incomplete data. |
| Fallback provider unreachable | 503 | Weather provider could not be reached. |
| Fallback provider times out | 504 | Weather provider took too long to respond. |
| Browser can't reach this server | n/a | Network error. Check your connection and that the server is running. |

## Basic testing

With the app running:

```bash
curl -i "http://localhost:8080/api/weather?city=Mumbai"         # 200
curl -i "http://localhost:8080/api/weather?city=notarealcity123" # 404
curl -i "http://localhost:8080/api/weather"                      # 400
```

(In Windows PowerShell, use `curl.exe`.)

In the browser:

1. Search `Delhi`: a spinner appears, then the weather card.
2. Search `asdfqwerzxcv`: "City not found" appears.
3. Stop the server and search again: the network error appears.
4. Restart without an API key: weather and the REST endpoint still work via Open-Meteo.
5. Choose 7 days on a phone: the forecast cards scroll horizontally. Toggle Celsius/Fahrenheit and verify the same measurements convert correctly.

## Troubleshooting

- **Port 8080 in use:** change `server.port` in `application.properties`.
- **OpenWeatherMap not configured:** optional. Open-Meteo supplies current weather automatically. To enable OpenWeatherMap, configure your key as above.
- **OpenWeatherMap key not active:** the app falls back to Open-Meteo. Wait for activation and retry.


### Neighbourhood search

Open-Meteo/GeoNames handles normal city suggestions. When a submitted name has no exact
city match, SkyCast can make one occasional lookup using the [Photon demo geocoder](https://github.com/komoot/photon)
based on [OpenStreetMap data](https://www.openstreetmap.org/copyright). It does not call
Photon on every keystroke. The Spring Boot fallback endpoint caches place lookups and limits new upstream calls. Place results are also cached in the browser for 24 hours; the selected
coordinates are used consistently for weather, map and local alerts. A reverse-geocoding request
to BigDataCloud may fill in a missing parent city. Search terms are sent to those providers;
coverage is not guaranteed. The public Photon demo is for very occasional searches; for a
higher-traffic deployment, configure a dedicated geocoder instead.
