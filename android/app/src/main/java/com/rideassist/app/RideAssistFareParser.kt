package com.rideassist.app

import kotlin.math.abs
import kotlin.math.round

enum class RouteMatchStatus(val wireValue: String) {
    NOT_APPLICABLE("not_applicable"),
    MATCHED("matched"),
    MISMATCH("mismatch"),
    ROUTE_INFO_UNAVAILABLE("route_info_unavailable")
}

data class RouteMatchResult(
    val status: RouteMatchStatus,
    val passes: Boolean
)

object RideAssistFareParser {
    private val NON_RIDE_REGEX = Regex(
        """\b(bonus|incentive|quest|streak|referral|cashback|promo|today'?s\s+earnings|daily\s+earnings|weekly\s+earnings|payout|wallet\s+balance|trip\s+completed|ride\s+completed|payment\s+received|rating\s+updated|kyc)\b""",
        RegexOption.IGNORE_CASE
    )

    private val LABELED_REGEX = Regex(
        """\b(?:total|est\.?\s*fare|estimated\s*fare|trip\s*fare|ride\s*fare|fare|offer)\s*[:\-]?\s*(?:₹|(?<![a-zA-Z])(?:rs\.|rs\b|inr\b))?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\s*(?:km|m|min|mins|hr|hrs)\b)""",
        RegexOption.IGNORE_CASE
    )

    private val CURRENCY_REGEX = Regex(
        """(?<![a-zA-Z])([+-])?\s*(?:₹|(?:rs\.|rs\b|inr\b))\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\s*(?:km|m|min|mins|hr|hrs)\b)""",
        RegexOption.IGNORE_CASE
    )

    private val RUPEES_SUFFIX_REGEX = Regex(
        """(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:rupees|rs\.|rs\b|inr\b)""",
        RegexOption.IGNORE_CASE
    )

    private val ROUTE_DELIMITER_REGEX = Regex("""\bto\b|→|->""", RegexOption.IGNORE_CASE)

    private val PACKAGE_MAP = mapOf(
        "com.ubercab.driver" to Pair("uber", "Uber Driver"),
        "com.rapido.rider" to Pair("rapido", "Rapido Captain"),
        "com.rapido.captain" to Pair("rapido", "Rapido Captain"),
        "in.juspay.nammayatripartner" to Pair("namma_yatri", "Namma Yatri Driver"),
        "com.olacabs.oladriver" to Pair("ola", "Ola Driver"),
        "sinet.startup.indriver" to Pair("indrive", "inDrive Driver")
    )

    fun identifyPlatform(packageName: String): Pair<String, String>? {
        return PACKAGE_MAP[packageName.trim().lowercase()]
    }

    fun comparisonSymbol(method: String): String = when (method) {
        "gt" -> ">"
        "eq" -> "="
        else -> "≥"
    }

    private fun parseNumber(raw: String): Double? {
        val clean = raw.replace(",", "").trim()
        val value = clean.toDoubleOrNull() ?: return null
        if (!value.isFinite() || value <= 0.0 || value > 50000.0) return null
        return round(value * 100.0) / 100.0
    }

    fun extractFareInr(title: String?, body: String?): Double? {
        val text = "${title.orEmpty()} ${body.orEmpty()}".replace(Regex("\\s+"), " ").trim()
        if (text.isEmpty() || NON_RIDE_REGEX.containsMatchIn(text)) return null

        val labeled = LABELED_REGEX.findAll(text).mapNotNull { parseNumber(it.groupValues[1]) }.toList()
        if (labeled.isNotEmpty()) return labeled.maxOrNull()

        val primaryCurrency = mutableListOf<Double>()
        for (match in CURRENCY_REGEX.findAll(text)) {
            val sign = match.groupValues[1]
            if (sign == "+" || sign == "-") continue
            parseNumber(match.groupValues[2])?.let { primaryCurrency.add(it) }
        }
        if (primaryCurrency.isNotEmpty()) return primaryCurrency.maxOrNull()

        val suffix = RUPEES_SUFFIX_REGEX.findAll(text).mapNotNull { parseNumber(it.groupValues[1]) }.toList()
        if (suffix.isNotEmpty()) return suffix.maxOrNull()

        return null
    }

    fun isEligible(fareInr: Double?, minimumFareInr: Int, comparisonMethod: String = "gte"): Boolean {
        if (fareInr == null || !fareInr.isFinite() || fareInr <= 0.0 || minimumFareInr < 0) return false
        val normalized = round(fareInr * 100.0) / 100.0
        val threshold = minimumFareInr.toDouble()
        return when (comparisonMethod) {
            "gt" -> normalized > threshold
            "eq" -> abs(normalized - threshold) < 0.005
            else -> normalized >= threshold
        }
    }

    private fun normalizeTokens(value: String): List<String> {
        return value.lowercase()
            .replace(Regex("[^a-z0-9\\s]"), " ")
            .split(Regex("\\s+"))
            .filter { it.length >= 3 }
    }

    private fun textMatchesLocation(haystack: String, target: String): Boolean {
        val cleanH = haystack.lowercase().trim()
        val cleanT = target.lowercase().trim()
        if (cleanH.isEmpty() || cleanT.isEmpty()) return false
        if (cleanH.contains(cleanT)) return true
        val tokens = normalizeTokens(cleanT)
        if (tokens.isEmpty()) return false
        return tokens.all { cleanH.contains(it) }
    }

    fun evaluateRouteMatch(
        locationFilterEnabled: Boolean,
        fromLocation: String?,
        toLocation: String?,
        pickupInfo: String?,
        dropInfo: String?,
        rawText: String?
    ): RouteMatchResult {
        if (!locationFilterEnabled) {
            return RouteMatchResult(RouteMatchStatus.NOT_APPLICABLE, true)
        }
        val wantFrom = fromLocation?.trim().orEmpty()
        val wantTo = toLocation?.trim().orEmpty()
        if (wantFrom.isEmpty() && wantTo.isEmpty()) {
            return RouteMatchResult(RouteMatchStatus.NOT_APPLICABLE, true)
        }

        val pickup = pickupInfo?.trim().orEmpty()
        val drop = dropInfo?.trim().orEmpty()
        val raw = rawText?.trim().orEmpty()

        if (wantFrom.isNotEmpty() && pickup.isEmpty() && raw.isEmpty()) {
            return RouteMatchResult(RouteMatchStatus.ROUTE_INFO_UNAVAILABLE, false)
        }
        if (wantTo.isNotEmpty() && drop.isEmpty() && raw.isEmpty()) {
            return RouteMatchResult(RouteMatchStatus.ROUTE_INFO_UNAVAILABLE, false)
        }
        if (wantFrom.isNotEmpty() && wantTo.isNotEmpty() && drop.isEmpty() && !ROUTE_DELIMITER_REGEX.containsMatchIn(raw)) {
            return RouteMatchResult(RouteMatchStatus.ROUTE_INFO_UNAVAILABLE, false)
        }

        val fromHaystack = if (pickup.isNotEmpty()) pickup else raw
        val toHaystack = if (drop.isNotEmpty()) drop else raw

        val fromOk = wantFrom.isEmpty() || textMatchesLocation(fromHaystack, wantFrom)
        val toOk = wantTo.isEmpty() || textMatchesLocation(toHaystack, wantTo)

        return if (fromOk && toOk) {
            RouteMatchResult(RouteMatchStatus.MATCHED, true)
        } else {
            RouteMatchResult(RouteMatchStatus.MISMATCH, false)
        }
    }
}
