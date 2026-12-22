// ============================================================
// 1. DATA AND SETTINGS
// ============================================================
// These arrays hold the choices used in forms.
const categories = ["Sightseeing", "Food", "Shopping", "Adventure", "Transport", "Hotel", "Other"];
const currencies = ["INR", "EUR", "GBP", "USD", "JPY", "AUD", "BRL", "CAD", "CHF", "CNY", "CZK", "DKK",
  "HKD", "HUF", "IDR", "ILS", "ISK", "KRW", "MXN", "MYR", "NOK", "NZD", "PHP", "PLN", "RON",
  "SEK", "SGD", "THB", "TRY", "ZAR"];
const storageKey = "tripwise_data_v1";

// All changing information is kept in one object.
const state = {
  page: "dashboard",
  city: null,
  weather: null,
  trips: [],
  activeTripId: null
};

// Find one HTML element using its ID.
function getElement(id) {
  return document.getElementById(id);
}

// Turn a value into text that can be displayed in HTML.
function text(value) {
  const element = document.createElement("span");
  element.textContent = value == null ? "" : String(value);
  return element.innerHTML.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Make an ID for a new trip or activity.
function newId() {
  return String(new Date().getTime()) + String(Math.floor(Math.random() * 100000));
}

// Add a zero to single-digit dates.
function twoDigits(number) {
  return number < 10 ? "0" + number : String(number);
}

// Return today's date in the format used by date inputs.
function today() {
  const date = new Date();
  const month = twoDigits(date.getMonth() + 1);
  const day = twoDigits(date.getDate());
  return date.getFullYear() + "-" + month + "-" + day;
}

// Show a currency code followed by the amount.
function money(amount, currency) {
  return currency + " " + (Number(amount) || 0).toFixed(2);
}

// Show a short message at the bottom of the page.
function notice(message) {
  getElement("notice").textContent = message;
  clearTimeout(notice.timer);
  notice.timer = setTimeout(function () { getElement("notice").textContent = ""; }, 3500);
}

// ============================================================
// 2. SAVE AND LOAD
// ============================================================
// localStorage stores strings, so objects are converted to JSON.
// Keep the stored object so older saved information is preserved.
let savedData = {};

function saveData() {
  savedData.trips = state.trips;
  savedData.lastTripId = state.activeTripId;
  try {
    localStorage.setItem(storageKey, JSON.stringify(savedData));
  } catch {
    notice("Could not save data in this browser.");
  }
}

function loadData() {
  try {
    savedData = JSON.parse(localStorage.getItem(storageKey) || "{}") || {};
    state.trips = Array.isArray(savedData.trips) ? savedData.trips.filter(function (trip) {
      return trip && trip.id && trip.name;
    }) : [];
    state.activeTripId = savedData.lastTripId || (state.trips[0] && state.trips[0].id);
  } catch {
    savedData = {};
    notice("Saved data could not be read. You can still use TripWise.");
  }
  try {
    setTheme(localStorage.getItem("tripwise_theme") || "light");
  } catch {
    setTheme("light");
  }
}

// Change the colours and remember the choice.
function setTheme(theme) {
  if (theme === "dark") {
    document.body.classList.add("dark");
    getElement("theme-button").textContent = "Light mode";
  } else {
    document.body.classList.remove("dark");
    getElement("theme-button").textContent = "Dark mode";
  }
  try { localStorage.setItem("tripwise_theme", theme); } catch { /* Storage may be unavailable. */ }
}

// Find the trip currently selected by the user.
function activeTrip() {
  return state.trips.find(function (trip) { return trip.id === state.activeTripId; });
}

// ============================================================
// 3. NAVIGATION
// ============================================================
// Show one section and hide the other sections.
function showPage(page) {
  state.page = page;
  document.querySelectorAll(".page").forEach(function (section) {
    section.hidden = section.id !== page;
  });
  document.querySelectorAll(".sidebar [data-page]").forEach(function (button) {
    if (button.dataset.page === page) button.classList.add("active");
    else button.classList.remove("active");
  });
  if (page === "dashboard") renderDashboard();
  if (page === "trips") renderTrips();
  if (page === "itinerary") renderItinerary();
  window.scrollTo(0, 0);
}

// ============================================================
// 4. API REQUESTS
// ============================================================
// Get online data and turn the response into a JavaScript object.
let pendingRequests = 0;

async function getJson(url) {
  pendingRequests++;
  getElement("loading-status").hidden = false;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error("The service returned an error. Please retry.");
    return await response.json();
  } finally {
    pendingRequests--;
    getElement("loading-status").hidden = pendingRequests === 0;
  }
}

// Ask the city search service for matching cities.
async function searchCities(query) {
  const url = "https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(query) +
    "&count=10&language=en&format=json";
  const data = await getJson(url);
  return data.results || [];
}

// Ask the weather service for the city's forecast.
async function getWeather(city) {
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + city.latitude +
    "&longitude=" + city.longitude + "&timezone=auto&forecast_days=7" +
    "&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code" +
    "&hourly=precipitation_probability" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset";
  return await getJson(url);
}

// Get the exchange rate between two currencies.
async function getRate(from, to) {
  const url = "https://api.frankfurter.dev/v1/latest?base=" + from + "&symbols=" + to;
  const data = await getJson(url);
  if (!data.rates || !data.rates[to]) throw new Error("Exchange rate unavailable.");
  return { rate: data.rates[to], date: data.date };
}

// Turn a weather code into a readable description.
function weatherName(code) {
  if (code === 0) return "Clear sky";
  if (code <= 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code <= 48) return "Fog";
  if (code <= 57) return "Drizzle";
  if (code <= 67) return "Rain";
  if (code <= 77) return "Snow";
  if (code <= 82) return "Rain showers";
  if (code <= 86) return "Snow showers";
  return "Thunderstorm";
}

// Choose a colour for the current weather.
function weatherClass(code) {
  if (code === 0) return "weather-clear";
  if (code <= 48) return "weather-cloud";
  if (code <= 67) return "weather-rain";
  if (code <= 77) return "weather-snow";
  if (code <= 82) return "weather-rain";
  if (code <= 86) return "weather-snow";
  return "weather-rain";
}

// Display a temperature in Celsius.
function temperature(value) {
  if (value == null) return "—";
  return Math.round(value) + "°C";
}

// Show the current time in the city's time zone.
function localTime(city) {
  try {
    const date = new Date();
    return date.toLocaleTimeString("en-IN", {
      timeZone: city.timezone || "UTC", hour: "2-digit", minute: "2-digit"
    });
  } catch {
    return "Time unavailable";
  }
}

// ============================================================
// 5. SEARCH AND DESTINATION CARDS
// ============================================================
// Keep search results and saved cities in a simple array.
const cityList = [];

// Find a city using its ID.
function findCity(id) {
  return cityList.find(function (city) { return String(city.id) === String(id); });
}

// Remember cities so their buttons can find them later.
function rememberCities(cities) {
  cities.forEach(function (city) {
    if (!findCity(city.id)) cityList.push(city);
  });
}

// Build the HTML for one city card.
function cityCard(city) {
  rememberCities([city]);
  return '<article class="card">' +
    '<h3>' + text(city.name) + '</h3>' +
    '<p class="muted">' + text([city.admin1, city.country].filter(Boolean).join(", ")) + '</p>' +
    '<p class="muted">' + text(city.timezone || "UTC") + '</p>' +
    '<div class="actions">' +
    '<button data-action="select-city" data-id="' + text(city.id) + '">View city</button>' +
    '<button class="secondary" data-action="plan-trip" data-id="' + text(city.id) + '">Plan trip</button>' +
    '</div></article>';
}

// Search for cities and display the results.
async function runSearch(query) {
  const target = getElement("search-results");
  query = query.trim();
  if (query.length < 2) {
    target.textContent = "Enter at least two characters.";
    return;
  }
  target.textContent = "Searching cities...";
  try {
    const cities = await searchCities(query);
    rememberCities(cities);
    if (!cities.length) {
      target.textContent = "No cities found. Try another name.";
      return;
    }
    target.innerHTML = '<div class="cards">' + cities.map(cityCard).join("") + '</div>';
  } catch (error) {
    target.innerHTML = '<p class="error">Search failed. Check your connection and try again.</p>' +
      '<button class="secondary" data-action="retry-search" data-query="' + text(query) +
      '">Retry</button>';
  }
}

// Select a city and load its weather.
async function selectCity(city) {
  if (!city) return;
  state.city = city;
  getElement("selected-city").textContent = city.name + ", " + city.country;
  state.weather = null;
  getElement("currency-from").value = "INR";
  showPage("dashboard");
  getElement("destination").innerHTML = '<div class="card">Loading weather for ' + text(city.name) + '...</div>';
  try {
    const weather = await getWeather(city);
    // Ignore a result if the user has already selected another city.
    if (state.city !== city) return;
    state.weather = weather;
    renderDashboard();
  } catch (error) {
    if (state.city !== city) return;
    getElement("destination").innerHTML = '<div class="card"><p class="error">Weather could not be loaded.</p>' +
      '<button data-action="refresh">Retry weather</button></div>';
    getElement("forecast").innerHTML = "";
  }
}

// ============================================================
// 6. DASHBOARD AND WEATHER
// ============================================================
// Update the dashboard using the selected city and trip.
function renderDashboard() {
  const city = state.city;
  const weather = state.weather;
  if (!city) {
    getElement("destination").innerHTML = '<section class="city-hero"><h2>Plan your next trip</h2>' +
      '<p>Search for a city to view its weather and local time.</p></section>';
    getElement("forecast").innerHTML = "";
  } else if (weather && weather.current) {
    const current = weather.current;
    const daily = weather.daily;
    getElement("destination").innerHTML = '<section class="city-hero ' + weatherClass(current.weather_code) + '">' +
      '<h2>' + text(city.name) + ', ' + text(city.country) + '</h2>' +
      '<p>' + text([city.admin1, city.country].filter(Boolean).join(", ")) + '</p>' +
      '<p>Local time <span id="local-clock">' + text(localTime(city)) + '</span> · ' + text(city.timezone || weather.timezone) + '</p>' +
      '<div class="big-temp">' + temperature(current.temperature_2m) + '</div>' +
      '<p>' + weatherName(current.weather_code) + '</p>' +
      '<div class="metrics">' +
      '<div class="metric"><strong>Humidity</strong>' + current.relative_humidity_2m + '%</div>' +
      '<div class="metric"><strong>Wind</strong>' + current.wind_speed_10m + ' km/h</div>' +
      '<div class="metric"><strong>Rain chance</strong>' + rainChance(weather) + '%</div>' +
      '<div class="metric"><strong>Coordinates</strong>' + Number(city.latitude).toFixed(2) + ', ' +
      Number(city.longitude).toFixed(2) + '</div>' +
      (city.population ? '<div class="metric"><strong>Population</strong>' + text(city.population) + '</div>' : '') + '</div>' +
      '<div class="actions"><button data-action="plan-trip" data-id="' + text(city.id) + '">Plan trip</button></div></section>';
    if (daily && daily.time) {
      const days = daily.time.map(function (date, index) {
        return '<div class="forecast-day ' + weatherClass(daily.weather_code[index]) + '"><strong>' + text(date) + '</strong>' +
          '<div>' + weatherName(daily.weather_code[index]) + '</div>' +
          '<div>' + temperature(daily.temperature_2m_max[index]) + ' / ' +
          temperature(daily.temperature_2m_min[index]) + '</div>' +
          '<div>Rain ' + (daily.precipitation_probability_max[index] || 0) + '%</div></div>';
      }).join("");
      getElement("forecast").innerHTML = '<section class="card"><h2>7-day forecast</h2>' +
        '<p class="muted">Sunrise ' + text(daily.sunrise[0]) + ' · Sunset ' + text(daily.sunset[0]) + '</p>' +
        '<div class="forecast">' + days + '</div></section>';
    }
  }
  renderBudget("budget-summary");
  const trip = activeTrip();
  getElement("preview").innerHTML = trip
    ? '<p>' + text(trip.name) + ' · ' + trip.activities.length + ' activities</p>' +
      '<button data-page="itinerary">Open itinerary</button>'
    : '<p class="muted">Create a trip to start planning.</p><button data-action="new-trip">Create trip</button>';
}

// Find the current chance of rain in the forecast.
function rainChance(weather) {
  const hour = String(weather.current.time || "").slice(0, 13);
  const times = weather.hourly && weather.hourly.time || [];
  for (let i = 0; i < times.length; i++) {
    if (times[i].slice(0, 13) === hour) return weather.hourly.precipitation_probability[i] || 0;
  }
  return weather.daily.precipitation_probability_max[0] || 0;
}

// Multiply the amount by the exchange rate.
async function convertCurrency() {
  const amount = Number(getElement("amount").value);
  const from = getElement("currency-from").value;
  const to = getElement("currency-to").value;
  const result = getElement("currency-result");
  if (!isFinite(amount) || amount <= 0 || !from || !to || from === to) {
    result.textContent = "Enter a positive amount and select two different currencies.";
    return;
  }
  result.textContent = "Calculating exchange rate...";
  const button = getElement("currency-form").querySelector("button");
  button.disabled = true;
  try {
    const rate = await getRate(from, to);
    result.textContent = money(amount, from) + " = " + money(amount * rate.rate, to) +
      " · Rate " + rate.rate + " · Updated " + rate.date;
  } catch {
    result.innerHTML = 'Conversion failed. <button class="secondary" data-action="retry-currency">Retry</button>';
  } finally {
    button.disabled = false;
  }
}

// ============================================================
// 7. TRIPS
// ============================================================
// The same dialog is used for creating and editing a trip.
let editingTripId = null;
let editingActivityId = null;
let previousFocus = null;

// Put a form inside the pop-up and open it.
function openDialog(title, html) {
  previousFocus = document.activeElement;
  getElement("dialog-title").textContent = title;
  getElement("dialog-content").innerHTML = html;
  getElement("dialog").hidden = false;
  getElement("close-dialog").focus();
}

// Close the pop-up form.
function closeDialog() {
  if (getElement("dialog").hidden) return;
  getElement("dialog").hidden = true;
  if (previousFocus) previousFocus.focus();
}

// Build the choices for a dropdown.
function options(items, selected) {
  return items.map(function (item) {
    return '<option value="' + text(item) + '"' + (item === selected ? " selected" : "") + '>' +
      text(item) + '</option>';
  }).join("");
}

// Open a form for creating or editing a trip.
function openTripForm(trip, city) {
  editingTripId = trip ? trip.id : null;
  const start = trip ? trip.startDate : today();
  const end = trip ? trip.endDate : today();
  openDialog(trip ? "Edit trip" : "Create trip", `
    <form id="trip-form" class="form">
      <label>Trip name <input name="name" required value="${text(trip && trip.name)}"></label>
      <div class="two-columns">
        <label>Start date <input type="date" name="startDate" required value="${text(start)}"></label>
        <label>End date <input type="date" name="endDate" required value="${text(end)}"></label>
      </div>
      <div class="two-columns">
        <label>Budget <input type="number" name="budget" min="0" step="any" required value="${trip ? Number(trip.budget) || 0 : 10000}"></label>
        <label>Currency <select name="budgetCurrency">${options(currencies, trip ? trip.budgetCurrency : "INR")}</select></label>
      </div>
      <label>Destination <select name="destination" id="trip-city" required></select></label>
      <label>Notes <textarea name="notes">${text(trip && trip.notes)}</textarea></label>
      <p id="form-error" class="error" role="alert"></p>
      <button>Save trip</button>
    </form>`);
  const selected = trip && trip.destinations && trip.destinations[0] ? trip.destinations[0] : city;
  getElement("trip-city").innerHTML = '<option value="">Choose a city</option>' + cityList.map(function (item) {
    return '<option value="' + text(item.id) + '">' + text(item.name + ", " + item.country) + '</option>';
  }).join("");
  if (selected) getElement("trip-city").value = selected.id;
  if (!cityList.length) {
    getElement("form-error").textContent = "Search for a city first, then choose Plan trip.";
  }
}

// Read the form, check the values, and save the trip.
function saveTrip(form) {
  const data = form.elements;
  const name = data.name.value.trim();
  const start = data.startDate.value;
  const end = data.endDate.value;
  const budget = Number(data.budget.value);
  const city = findCity(data.destination.value);
  if (!city) {
    getElement("form-error").textContent = "Search for and select a destination first.";
    return;
  }
  if (!name || !start || !end || end < start || !isFinite(budget) || budget < 0) {
    getElement("form-error").textContent = "Enter a name, valid dates and a non-negative budget.";
    return;
  }
  let trip = state.trips.find(function (item) { return item.id === editingTripId; });
  if (!trip) {
    trip = { id: newId(), activities: [], createdAt: today() };
    state.trips.push(trip);
  }
  trip.name = name;
  trip.startDate = start;
  trip.endDate = end;
  trip.budget = budget;
  trip.budgetCurrency = data.budgetCurrency.value;
  trip.notes = data.notes.value.trim();
  if (!trip.destinations) trip.destinations = [];
  if (trip.destinations.length) trip.destinations[0] = city;
  else trip.destinations.push(city);
  state.activeTripId = trip.id;
  saveData();
  closeDialog();
  showPage("trips");
  notice("Trip saved.");
}

// Show a card for each saved trip.
function renderTrips() {
  if (!state.trips.length) {
    getElement("trip-list").innerHTML = '<div class="card">No saved trips yet. Create your first trip.</div>';
    return;
  }
  getElement("trip-list").innerHTML = state.trips.map(function (trip) {
    const id = text(trip.id);
    const names = (trip.destinations || []).map(function (city) { return city.name; }).join(", ");
    return `<article class="card">
      <h2>${text(trip.name)}</h2>
      <p class="muted">${text(trip.startDate)} to ${text(trip.endDate)}</p>
      <p>Destinations: ${text(names || "None")}</p>
      <p>Budget: ${money(trip.budget, trip.budgetCurrency)}</p>
      <p>${text(trip.notes)}</p>
      <div class="actions">
        <button data-action="open-trip" data-id="${id}">Itinerary</button>
        <button class="secondary" data-action="edit-trip" data-id="${id}">Edit</button>
        <button class="secondary" data-action="copy-trip" data-id="${id}">Duplicate</button>
        <button class="danger" data-action="delete-trip" data-id="${id}">Delete</button>
      </div>
    </article>`;
  }).join("");
}

// ============================================================
// 8. ITINERARY AND BUDGET
// ============================================================
// Open a form for an itinerary activity.
function openActivityForm(activity) {
  const trip = activeTrip();
  if (!trip) {
    notice("Create a trip first.");
    showPage("trips");
    return;
  }
  editingActivityId = activity ? activity.id : null;
  openDialog(activity ? "Edit activity" : "Add activity", `
    <form id="activity-form" class="form">
      <label>Activity title <input name="title" required value="${text(activity && activity.title)}"></label>
      <label>Date <input type="date" name="date" required value="${text(activity ? activity.date : trip.startDate)}"></label>
      <div class="two-columns">
        <label>Start time <input type="time" name="startTime" required value="${text(activity ? activity.startTime : "09:00")}"></label>
        <label>End time <input type="time" name="endTime" required value="${text(activity ? activity.endTime : "10:00")}"></label>
      </div>
      <label>Location <input name="location" required value="${text(activity && activity.location)}"></label>
      <label>Category <select name="category">${options(categories, activity ? activity.category : categories[0])}</select></label>
      <label>Estimated cost (${text(trip.budgetCurrency)}) <input type="number" name="cost" min="0" step="any" required value="${activity ? Number(activity.cost) || 0 : 0}"></label>
      <label>Notes <textarea name="notes">${text(activity && activity.notes)}</textarea></label>
      <p id="form-error" class="error" role="alert"></p>
      <button>Save activity</button>
    </form>`);
}

// Check and save the activity entered in the form.
function saveActivity(form) {
  const trip = activeTrip();
  if (!trip) return;
  const data = form.elements;
  const activity = {
    id: editingActivityId || newId(),
    title: data.title.value.trim(),
    date: data.date.value,
    startTime: data.startTime.value,
    endTime: data.endTime.value,
    location: data.location.value.trim(),
    category: data.category.value,
    cost: Number(data.cost.value),
    notes: data.notes.value.trim()
  };
  if (!activity.title || !activity.location || !activity.date || !activity.startTime ||
      !activity.endTime || activity.endTime <= activity.startTime || !isFinite(activity.cost) || activity.cost < 0) {
    getElement("form-error").textContent = "Complete all fields. End time must be after start time and cost cannot be negative.";
    return;
  }
  if (editingActivityId) {
    for (let i = 0; i < trip.activities.length; i++) {
      if (trip.activities[i].id === editingActivityId) trip.activities[i] = activity;
    }
  } else {
    trip.activities.push(activity);
  }
  saveData();
  closeDialog();
  renderItinerary();
  notice("Activity saved.");
}

// Add up activity costs and display the budget summary.
function renderBudget(targetId) {
  const trip = activeTrip();
  if (!trip) {
    getElement(targetId).innerHTML = '<p class="muted">Create a trip to track your budget.</p>';
    return;
  }
  const spent = trip.activities.reduce(function (sum, item) { return sum + (Number(item.cost) || 0); }, 0);
  const budget = Number(trip.budget) || 0;
  const remaining = budget - spent;
  const days = Math.max(1, Math.round((new Date(trip.endDate) - new Date(trip.startDate)) / 86400000) + 1) || 1;
  const percent = budget > 0 ? Math.round(spent / budget * 100) : 0;
  const categoriesList = categories.map(function (category) {
    const total = trip.activities.filter(function (item) { return item.category === category; })
      .reduce(function (sum, item) { return sum + (Number(item.cost) || 0); }, 0);
    return '<div class="row"><span>' + category + '</span><strong>' + money(total, trip.budgetCurrency) + '</strong></div>';
  }).join("");
  getElement(targetId).innerHTML = `<p><strong>${text(trip.name)}</strong></p>
    <div class="row"><span>Total budget</span><strong>${money(budget, trip.budgetCurrency)}</strong></div>
    <div class="row"><span>Spent</span><strong>${money(spent, trip.budgetCurrency)}</strong></div>
    <div class="row"><span>Remaining</span><strong>${money(remaining, trip.budgetCurrency)}</strong></div>
    <div class="row"><span>Daily average</span><strong>${money(spent / days, trip.budgetCurrency)}</strong></div>
    <p>${percent}% of budget used</p>
    <progress max="100" value="${Math.min(100, percent)}"></progress>
    <details><summary>Cost by category</summary>${categoriesList}</details>`;
}

// Make the HTML for one activity card.
function activityCard(item, currency) {
  return `<article class="card activity-card">
    <span class="tag">${text(item.category)}</span><h3>${text(item.title)}</h3>
    <p>${text(item.startTime)} - ${text(item.endTime)} · ${text(item.location)}</p>
    <p>${money(item.cost, currency)}</p><p class="muted">${text(item.notes)}</p>
    <div class="actions">
      <button class="secondary" data-action="edit-activity" data-id="${text(item.id)}">Edit</button>
      <button class="danger" data-action="delete-activity" data-id="${text(item.id)}">Delete</button>
    </div></article>`;
}

// Make the section for one day.
function activityDay(day, activities, currency) {
  const items = activities.filter(function (item) { return item.date === day; });
  let total = 0;
  let cards = "";
  items.forEach(function (item) {
    total = total + (Number(item.cost) || 0);
    cards = cards + activityCard(item, currency);
  });
  return `<section class="activity-day"><h2>${text(day)}</h2>
    <p class="muted">Daily total: ${money(total, currency)}</p>
    ${cards}</section>`;
}

// Group the activities by date and show them.
function renderItinerary() {
  const trip = activeTrip();
  getElement("itinerary-trip-name").textContent = trip ? trip.name : "";
  getElement("trip-select").innerHTML = state.trips.length
    ? state.trips.map(function (item) {
        return '<option value="' + text(item.id) + '"' + (item.id === state.activeTripId ? " selected" : "") + '>' + text(item.name) + '</option>';
      }).join("")
    : '<option value="">No trips</option>';
  if (!trip) {
    getElement("activity-list").innerHTML = '<div class="card">Create a trip first. <button data-action="new-trip">New trip</button></div>';
    getElement("activity-count").textContent = "";
    renderBudget("itinerary-budget");
    return;
  }
  const date = getElement("filter-date").value;
  const category = getElement("filter-category").value;
  const activities = trip.activities.filter(function (item) {
    return (!date || item.date === date) && (category === "All" || item.category === category);
  }).sort(function (a, b) {
    const first = a.date + a.startTime;
    const second = b.date + b.startTime;
    if (first < second) return -1;
    if (first > second) return 1;
    return 0;
  });
  getElement("activity-count").textContent = activities.length + " activities shown";
  const dates = [];
  activities.forEach(function (item) {
    if (dates.indexOf(item.date) === -1) dates.push(item.date);
  });
  getElement("activity-list").innerHTML = dates.length ? dates.map(function (day) {
    return activityDay(day, activities, trip.budgetCurrency);
  }).join("") : '<div class="card">No activities match these filters.</div>';
  renderBudget("itinerary-budget");
}

// 9. EVENTS
// ============================================================
// One click listener handles buttons, including buttons created later.
document.addEventListener("click", function (event) {
  let button = event.target;
  while (button && button.tagName !== "BUTTON") button = button.parentElement;
  if (!button) return;
  if (button.dataset.page) {
    showPage(button.dataset.page);
    return;
  }
  const action = button.dataset.action;
  const id = button.dataset.id;
  const city = findCity(id);
  const trip = state.trips.find(function (item) { return item.id === id; });
  const currentTrip = activeTrip();
  const activity = currentTrip && currentTrip.activities.find(function (item) { return item.id === id; });

  switch (action) {
    case "select-city": selectCity(city); break;
    case "plan-trip": if (city) openTripForm(null, city); break;
    case "refresh":
      if (state.city) selectCity(state.city);
      else notice("Choose a city first.");
      break;
    case "retry-search": runSearch(button.dataset.query); break;
    case "retry-currency": convertCurrency(); break;
    case "new-trip": openTripForm(null, state.city); break;
    case "edit-trip": if (trip) openTripForm(trip, null); break;
    case "copy-trip":
      if (trip) {
        const copy = JSON.parse(JSON.stringify(trip));
        copy.id = newId();
        copy.name = trip.name + " (Copy)";
        copy.createdAt = today();
        copy.activities.forEach(function (item) { item.id = newId(); });
        state.trips.push(copy);
        saveData();
        renderTrips();
        notice("Trip duplicated.");
      }
      break;
    case "print-itinerary":
      if (currentTrip) window.print();
      else notice("Create a trip first.");
      break;
    case "open-trip":
      if (trip) {
        state.activeTripId = trip.id;
        saveData();
        showPage("itinerary");
      }
      break;
    case "delete-trip":
      if (trip && confirm("Delete " + trip.name + " and its activities?")) {
        state.trips = state.trips.filter(function (item) { return item.id !== id; });
        if (state.activeTripId === id) state.activeTripId = state.trips.length ? state.trips[0].id : null;
        saveData();
        renderTrips();
      }
      break;
    case "new-activity": openActivityForm(null); break;
    case "edit-activity": if (activity) openActivityForm(activity); break;
    case "delete-activity":
      if (activity && confirm("Delete " + activity.title + "?")) {
        currentTrip.activities = currentTrip.activities.filter(function (item) { return item.id !== id; });
        saveData();
        renderItinerary();
      }
      break;
  }
});

// Form submissions stay on the same page.
document.addEventListener("submit", function (event) {
  const form = event.target;
  event.preventDefault();
  if (form.id === "header-search" || form.id === "page-search") {
    const query = getElement(form.id === "header-search" ? "city-search" : "page-query").value;
    getElement("page-query").value = query;
    showPage("search");
    runSearch(query, null);
  } else if (form.id === "currency-form") {
    convertCurrency();
  } else if (form.id === "trip-form") {
    saveTrip(form);
  } else if (form.id === "activity-form") {
    saveActivity(form);
  }
});

getElement("close-dialog").addEventListener("click", closeDialog);
getElement("theme-button").addEventListener("click", function () {
  setTheme(document.body.classList.contains("dark") ? "light" : "dark");
});
// Clear old results when the search text changes.
getElement("page-query").addEventListener("input", function () {
  getElement("search-results").textContent = "";
});
document.addEventListener("keydown", function (event) {
  if (event.key === "Escape") closeDialog();
  if (event.key === "Tab" && !getElement("dialog").hidden) {
    const fields = getElement("dialog").querySelectorAll("button, input, select, textarea");
    const first = fields[0];
    const last = fields[fields.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
});
getElement("trip-select").addEventListener("change", function () {
  state.activeTripId = this.value;
  saveData();
  renderItinerary();
});
getElement("filter-date").addEventListener("change", renderItinerary);
getElement("filter-category").addEventListener("change", renderItinerary);
// ============================================================
// 10. START THE WEBSITE
// ============================================================
// Set up the dropdowns, load saved data, and show the dashboard.
function start() {
  getElement("currency-from").innerHTML = options(currencies, "INR");
  getElement("currency-to").innerHTML = options(currencies, "EUR");
  getElement("filter-category").innerHTML = options(["All"].concat(categories), "All");
  loadData();
  // Remember cities from saved trips so their buttons can find them.
  state.trips.forEach(function (trip) {
    if (!Array.isArray(trip.activities)) trip.activities = [];
    if (!Array.isArray(trip.destinations)) trip.destinations = [];
    rememberCities(trip.destinations);
  });
  getElement("currency-from").value = "INR";
  showPage("dashboard");
}

start();

// Update the displayed destination clock once per minute.
setInterval(function () {
  if (state.city && getElement("local-clock")) getElement("local-clock").textContent = localTime(state.city);
}, 60000);
