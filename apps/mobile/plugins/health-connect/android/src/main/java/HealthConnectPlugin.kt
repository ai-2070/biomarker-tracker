package io.github.ai2070.healthconnect

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.aggregate.AggregateMetric
import androidx.health.connect.client.records.BloodGlucoseRecord
import androidx.health.connect.client.records.BloodPressureRecord
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.Vo2MaxRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.time.Instant
import java.time.LocalDate
import java.time.Period
import java.time.ZoneOffset
import kotlin.reflect.KClass
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Health Connect for Biomarker Tracker. Only reads, only what the person allowed, and returns raw
 * readings: the page turns them into one value per day with the app's tested code. Nothing is sent
 * anywhere from here.
 */

@InvokeArg
class PermissionsArgs {
    lateinit var permissions: Array<String>
}

@InvokeArg
class DailyArgs {
    lateinit var from: String
    lateinit var to: String
}

@InvokeArg
class Interval {
    var start: Long = 0
    var end: Long = 0
}

@InvokeArg
class IntervalsArgs {
    lateinit var intervals: Array<Interval>
}

@InvokeArg
class RecordsArgs {
    lateinit var kind: String
    var from: Long = 0
    var to: Long = 0
}

private const val PROVIDER = "com.google.android.apps.healthdata"

/** Record types the app reads, by the name the page uses. */
private val KINDS: Map<String, KClass<out Record>> = mapOf(
    "sleep" to SleepSessionRecord::class,
    "steps" to StepsRecord::class,
    "restingHeartRate" to RestingHeartRateRecord::class,
    "hrv" to HeartRateVariabilityRmssdRecord::class,
    "oxygen" to OxygenSaturationRecord::class,
    "weight" to WeightRecord::class,
    "bodyFat" to BodyFatRecord::class,
    "bloodPressure" to BloodPressureRecord::class,
    "glucose" to BloodGlucoseRecord::class,
    "vo2max" to Vo2MaxRecord::class,
    "exercise" to ExerciseSessionRecord::class,
)

@TauriPlugin
class HealthConnectPlugin(private val activity: Activity) : Plugin(activity) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val contract = PermissionController.createRequestPermissionResultContract()

    private fun client(): HealthConnectClient? =
        if (HealthConnectClient.getSdkStatus(activity, PROVIDER) == HealthConnectClient.SDK_AVAILABLE) HealthConnectClient.getOrCreate(activity) else null

    /** Runs a suspending read off the main thread and answers the page; errors become a plain message. */
    private fun answer(invoke: Invoke, work: suspend () -> JSObject) {
        scope.launch {
            try {
                invoke.resolve(work())
            } catch (e: SecurityException) {
                invoke.reject("Health Connect didn't allow this read. Check the app's permissions in Health Connect.")
            } catch (e: Exception) {
                invoke.reject(e.message ?: "Health Connect could not be read.")
            }
        }
    }

    @Command
    fun status(invoke: Invoke) {
        val status = when (HealthConnectClient.getSdkStatus(activity, PROVIDER)) {
            HealthConnectClient.SDK_AVAILABLE -> "available"
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update-required"
            else -> "unavailable"
        }
        invoke.resolve(JSObject().put("status", status).put("android", Build.VERSION.SDK_INT))
    }

    @Command
    fun granted(invoke: Invoke) {
        val c = client() ?: return invoke.resolve(JSObject().put("permissions", JSArray()))
        answer(invoke) { JSObject().put("permissions", JSArray(c.permissionController.getGrantedPermissions().toList())) }
    }

    @Command
    fun requestHealthPermissions(invoke: Invoke) {
        val args = invoke.parseArgs(PermissionsArgs::class.java)
        if (client() == null) return invoke.reject("Health Connect isn't available on this phone.")
        val intent = contract.createIntent(activity, args.permissions.toSet())
        startActivityForResult(invoke, intent, "permissionsResult")
    }

    @ActivityCallback
    fun permissionsResult(invoke: Invoke, result: ActivityResult) {
        val granted = contract.parseResult(result.resultCode, result.data)
        invoke.resolve(JSObject().put("permissions", JSArray(granted.toList())))
    }

    @Command
    fun openSettings(invoke: Invoke) {
        // Phones differ in which of these screens an app may open (the user's LineageOS phone opened none of
        // the first): this app's Health Connect permissions, Health Connect itself, then the app's own page in
        // Android settings (Permissions → Health Connect). The page says which one opened, or that none did.
        val tries = buildList {
            if (Build.VERSION.SDK_INT >= 34) {
                add("permissions" to Intent("android.health.connect.action.MANAGE_HEALTH_PERMISSIONS").putExtra(Intent.EXTRA_PACKAGE_NAME, activity.packageName))
            }
            add("health-connect" to Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS))
            add("app-settings" to Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", activity.packageName, null)))
        }
        for ((name, intent) in tries) {
            try {
                activity.startActivity(intent)
                return invoke.resolve(JSObject().put("opened", name))
            } catch (_: Exception) {
                // Not allowed or not there on this phone: try the next one.
            }
        }
        invoke.reject("This phone didn't open Health Connect's settings. Open Health Connect from Android's settings to change what the app may read.")
    }

    /** Steps and average heart rate per local day, added up by Health Connect itself (it removes overlaps between devices). */
    @Command
    fun readDaily(invoke: Invoke) {
        val args = invoke.parseArgs(DailyArgs::class.java)
        val c = client() ?: return invoke.reject("Health Connect isn't available on this phone.")
        answer(invoke) {
            val granted = c.permissionController.getGrantedPermissions()
            val days = JSArray()
            val metrics = buildSet<AggregateMetric<*>> {
                if ("android.permission.health.READ_STEPS" in granted) add(StepsRecord.COUNT_TOTAL)
                if ("android.permission.health.READ_HEART_RATE" in granted) add(HeartRateRecord.BPM_AVG)
            }
            if (metrics.isNotEmpty()) {
                var start = LocalDate.parse(args.from)
                val last = LocalDate.parse(args.to)
                // In 90-day pieces: one request over years can be refused.
                while (!start.isAfter(last)) {
                    val end = minOf(start.plusDays(90), last.plusDays(1))
                    val groups = c.aggregateGroupByPeriod(
                        AggregateGroupByPeriodRequest(metrics, TimeRangeFilter.between(start.atStartOfDay(), end.atStartOfDay()), Period.ofDays(1)),
                    )
                    for (g in groups) {
                        val day = JSObject().put("date", g.startTime.toLocalDate().toString())
                        g.result[StepsRecord.COUNT_TOTAL]?.let { day.put("steps", it) }
                        g.result[HeartRateRecord.BPM_AVG]?.let { day.put("heartRate", it) }
                        g.result.dataOrigins.firstOrNull()?.let { day.put("source", it.packageName) }
                        days.put(day)
                    }
                    start = end
                }
            }
            JSObject().put("days", days)
        }
    }

    /** Average heart rate and the number of readings in each interval: Health Connect adds them up, the page weighs them. */
    @Command
    fun heartRateDuring(invoke: Invoke) {
        val args = invoke.parseArgs(IntervalsArgs::class.java)
        val c = client() ?: return invoke.reject("Health Connect isn't available on this phone.")
        answer(invoke) {
            val out = JSArray()
            for (i in args.intervals) {
                val r = c.aggregate(
                    AggregateRequest(setOf(HeartRateRecord.BPM_AVG, HeartRateRecord.MEASUREMENTS_COUNT), TimeRangeFilter.between(Instant.ofEpochMilli(i.start), Instant.ofEpochMilli(i.end))),
                )
                val o = JSObject().put("start", i.start).put("end", i.end)
                r[HeartRateRecord.BPM_AVG]?.let { o.put("average", it) }
                r[HeartRateRecord.MEASUREMENTS_COUNT]?.let { o.put("count", it) }
                out.put(o)
            }
            JSObject().put("intervals", out)
        }
    }

    /** Raw records of one type, every page of them. */
    @Command
    fun readRecords(invoke: Invoke) {
        val args = invoke.parseArgs(RecordsArgs::class.java)
        val type = KINDS[args.kind] ?: return invoke.reject("Unknown record type ${args.kind}.")
        val c = client() ?: return invoke.reject("Health Connect isn't available on this phone.")
        answer(invoke) {
            val out = JSArray()
            var token: String? = null
            do {
                val response = c.readRecords(
                    ReadRecordsRequest(type, TimeRangeFilter.between(Instant.ofEpochMilli(args.from), Instant.ofEpochMilli(args.to)), pageToken = token),
                )
                for (r in response.records) out.put(toJson(r))
                token = response.pageToken
            } while (token != null)
            JSObject().put("records", out)
        }
    }
}

private fun offset(o: ZoneOffset?): Int = o?.totalSeconds ?: 0

/** One record as the page reads it: times in milliseconds, the time zone's offset in seconds, values in the app's units. */
private fun toJson(r: Record): JSObject {
    val o = JSObject().put("source", r.metadata.dataOrigin.packageName)
    fun at(t: Instant, z: ZoneOffset?) = o.put("time", t.toEpochMilli()).put("offset", offset(z))
    when (r) {
        is SleepSessionRecord -> {
            o.put("start", r.startTime.toEpochMilli()).put("end", r.endTime.toEpochMilli()).put("offset", offset(r.endZoneOffset))
            val stages = JSArray()
            for (s in r.stages) stages.put(JSObject().put("start", s.startTime.toEpochMilli()).put("end", s.endTime.toEpochMilli()).put("stage", s.stage))
            o.put("stages", stages)
        }
        is RestingHeartRateRecord -> at(r.time, r.zoneOffset).put("value", r.beatsPerMinute)
        is HeartRateVariabilityRmssdRecord -> at(r.time, r.zoneOffset).put("value", r.heartRateVariabilityMillis)
        is OxygenSaturationRecord -> at(r.time, r.zoneOffset).put("value", r.percentage.value)
        is WeightRecord -> at(r.time, r.zoneOffset).put("value", r.weight.inKilograms)
        is BodyFatRecord -> at(r.time, r.zoneOffset).put("value", r.percentage.value)
        is BloodPressureRecord -> at(r.time, r.zoneOffset).put("systolic", r.systolic.inMillimetersOfMercury).put("diastolic", r.diastolic.inMillimetersOfMercury)
        is BloodGlucoseRecord -> at(r.time, r.zoneOffset).put("value", r.level.inMillimolesPerLiter).put("relationToMeal", r.relationToMeal)
        is Vo2MaxRecord -> at(r.time, r.zoneOffset).put("value", r.vo2MillilitersPerMinuteKilogram)
        is StepsRecord -> o.put("start", r.startTime.toEpochMilli()).put("end", r.endTime.toEpochMilli()).put("offset", offset(r.startZoneOffset)).put("count", r.count)
        is ExerciseSessionRecord -> o.put("start", r.startTime.toEpochMilli()).put("end", r.endTime.toEpochMilli()).put("offset", offset(r.startZoneOffset)).put("type", r.exerciseType)
    }
    return o
}
