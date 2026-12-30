package com.example.weather.service;

import com.example.weather.exception.WeatherException;
import java.io.StringReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CompletableFuture;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.xml.parsers.DocumentBuilderFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.util.HtmlUtils;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

@Service
public class IndiaWeatherAlertService {
    private static final String BASE = "https://sachet.ndma.gov.in/cap_public_website/";
    private static final Pattern ENTRY = Pattern.compile(
            "<a\\s+href=\"https://sachet\\.ndma\\.gov\\.in/cap_public_website/FetchXMLFile\\?identifier=([0-9]+)\">([^<]+)</a>",
            Pattern.CASE_INSENSITIVE);
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private String feed;
    private Instant feedFetched = Instant.EPOCH;

    public List<WeatherAlertService.Alert> activeAlerts(List<String> areas) {
        List<String> names = areas.stream().filter(s -> s != null && s.length() >= 3 && s.length() <= 100)
                .limit(12).map(IndiaWeatherAlertService::normalize).filter(s -> !s.isBlank()).distinct().toList();
        if (names.isEmpty()) throw new WeatherException(400, "An area name is required for India alerts.");
        try {
            String currentFeed = feed();
            Matcher entries = ENTRY.matcher(currentFeed);
            List<String> urls = new ArrayList<>();
            while (entries.find() && urls.size() < 8) {
                String headline = HtmlUtils.htmlUnescape(entries.group(2));
                if (!matches(headline, names)) continue;
                urls.add(BASE + "FetchXMLFile?identifier=" + entries.group(1));
            }
            List<CompletableFuture<HttpResponse<String>>> requests = urls.stream().map(url -> {
                HttpRequest request = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(5)).GET().build();
                return client.sendAsync(request, HttpResponse.BodyHandlers.ofString());
            }).toList();
            CompletableFuture.allOf(requests.toArray(CompletableFuture[]::new)).join();
            List<WeatherAlertService.Alert> result = new ArrayList<>();
            for (int i = 0; i < urls.size() && result.size() < 5; i++) {
                HttpResponse<String> response = requests.get(i).join();
                if (response.statusCode() != 200) throw new WeatherException(503, "India's official warning feed is unavailable.");
                WeatherAlertService.Alert alert = parse(response.body(), urls.get(i), names, Instant.now());
                if (alert != null && result.stream().noneMatch(a -> a.headline().equals(alert.headline()))) {
                    result.add(alert);
                }
            }
            return result;
        } catch (WeatherException e) {
            throw e;
        } catch (Exception e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            throw new WeatherException(503, "India's official warning feed is unavailable.");
        }
    }

    private synchronized String feed() throws Exception {
        if (feed == null || Duration.between(feedFetched, Instant.now()).toMinutes() >= 2) {
            String next = get(BASE + "rss/rss_india.xml");
            if (!next.contains("CAP Disaster Alert Feeds") || !next.contains("FetchXMLFile?identifier=")) {
                throw new WeatherException(503, "India's official warning feed is unavailable.");
            }
            feed = next;
            feedFetched = Instant.now();
        }
        return feed;
    }

    private String get(String url) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(5)).GET().build();
        HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 200) throw new WeatherException(503, "India's official warning feed is unavailable.");
        return response.body();
    }

    static WeatherAlertService.Alert parse(String xml, String url, List<String> names, Instant now) throws Exception {
        DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
        factory.setNamespaceAware(true);
        factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
        var document = factory.newDocumentBuilder().parse(new InputSource(new StringReader(xml)));
        Element root = document.getDocumentElement();
        if (!"alert".equals(root.getLocalName()) || !"Actual".equals(value(root, "status"))
                || !("Alert".equals(value(root, "msgType")) || "Update".equals(value(root, "msgType")))
                || !"Public".equals(value(root, "scope"))) return null;
        NodeList infos = root.getElementsByTagNameNS("*", "info");
        for (int i = 0; i < infos.getLength(); i++) {
            Element info = (Element) infos.item(i);
            if (!"Met".equals(value(info, "category"))) continue;
            String language = value(info, "language");
            if (!language.isEmpty() && !language.toLowerCase(Locale.ROOT).startsWith("en")) continue;
            String headline = value(info, "headline");
            String expires = value(info, "expires");
            try {
                if (!OffsetDateTime.parse(expires).toInstant().isAfter(now)) continue;
                String effective = value(info, "effective");
                if (!effective.isEmpty() && OffsetDateTime.parse(effective).toInstant().isAfter(now)) continue;
            } catch (RuntimeException e) { continue; }
            if (headline.isEmpty() || !matches(headline, names)) continue;
            return new WeatherAlertService.Alert(value(info, "event"), headline,
                    value(info, "severity"), expires, url);
        }
        return null;
    }

    private static String value(Element element, String tag) {
        NodeList nodes = element.getElementsByTagNameNS("*", tag);
        if (nodes.getLength() == 0) nodes = element.getElementsByTagName(tag);
        return nodes.getLength() == 0 ? "" : nodes.item(0).getTextContent().trim();
    }

    static String normalize(String text) {
        return java.text.Normalizer.normalize(text, java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "").toLowerCase(Locale.ROOT)
                .replaceAll("[^\\p{L}\\p{N}]+", " ").trim();
    }

    static boolean matches(String text, List<String> names) {
        String padded = " " + normalize(text) + " ";
        return names.stream().anyMatch(name -> padded.contains(" " + normalize(name) + " "));
    }
}
