package io.github.deeptimemaze.drift

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothManager
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.telephony.PhoneStateListener
import android.telephony.SignalStrength
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager

// Bluetooth, Wi-Fi, mobile signal, magnetic field, air pressure and light, sent to the page as raw readings
// (dBm, µT, hPa, lux). The page scales them with ranges the user can tune.
// Privacy: of the radios, only signal strengths are read. No device names or addresses, network names or cell IDs are
// looked at, kept or sent. Each one is off until the page turns it on, and they all stop when the page closes.
class Radios(private val act: MainActivity) {
    private val on = mutableSetOf<String>()        // what the user has turned on
    private val running = mutableSetOf<String>()   // what is listening now (not while the app is in the background)
    private val main = Handler(Looper.getMainLooper())

    fun start(kind: String, done: (Boolean, String) -> Unit) {
        if (kind in on) return done(true, "")
        val why = when (kind) {
            "bt" -> btProblem()
            "wifi" -> if (act.packageManager.hasSystemFeature(PackageManager.FEATURE_WIFI)) null else "This phone has no Wi-Fi."
            "cell" -> if (act.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)) null else "This phone has no mobile radio."
            "mag", "air", "light" -> if (sm.getDefaultSensor(SENSORS.getValue(kind)) != null) null else "This phone has no ${NAMES.getValue(kind)} sensor."
            else -> "Drift does not know that source."
        }
        if (why != null) return done(false, why)
        val perms = when (kind) {
            "bt" -> if (Build.VERSION.SDK_INT >= 31) arrayOf(Manifest.permission.BLUETOOTH_SCAN) else arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)
            else -> emptyArray()
        }
        act.need(perms) { r ->
            if (!r.values.all { it }) return@need done(false, "That was not allowed. You can change it in Android settings, under Apps, Drift, Permissions.")
            try { begin(kind); on += kind; done(true, "") }
            catch (e: SecurityException) { done(false, "That was not allowed. You can change it in Android settings, under Apps, Drift, Permissions.") }
            catch (e: Exception) { end(kind); done(false, "That is not available right now.") }
        }
    }
    fun stop(kind: String) { on -= kind; end(kind); if (kind == "air") air0 = null }
    fun stopAll() { for (k in on.toList()) stop(k) }
    fun pause() { for (k in running.toList()) end(k) }
    fun resume() { for (k in on.toList()) if (k !in running) try { begin(k) } catch (e: Exception) { on -= k } }

    fun values(): Map<String, Double> = on.mapNotNull { k ->
        when (k) { "bt" -> btValue(); "wifi" -> wifiValue(); "cell" -> cellValue(); else -> sensed[k] }?.let { k to it }
    }.toMap()

    private fun begin(kind: String) {
        when (kind) { "bt" -> btBegin(); "wifi" -> wifiBegin(); "cell" -> cellBegin(); "mag", "air", "light" -> senseBegin(kind) }
        running += kind
    }
    private fun end(kind: String) {
        if (kind !in running) return
        running -= kind
        try { when (kind) { "bt" -> btEnd(); "wifi" -> wifiEnd(); "cell" -> cellEnd(); "mag", "air", "light" -> senseEnd(kind) } } catch (e: Exception) {}
    }

    // ------------------------------------------------------------ Bluetooth: the strongest device heard in the last 4 seconds, in dBm
    // Kept: only when each signal was heard and how strong it was. Nothing heard is -127.
    private val bluetooth get() = (act.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager?)?.adapter
    private val heard = ArrayDeque<Pair<Long, Int>>()
    private fun btProblem(): String? {
        val a = bluetooth ?: return "This phone has no Bluetooth."
        if (!act.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)) return "This phone can't scan for Bluetooth devices."
        if (!a.isEnabled) return "Bluetooth is off. Turn it on, then try again."
        if (Build.VERSION.SDK_INT < 31) {   // before Android 12, scanning only works with location on
            val lm = act.getSystemService(Context.LOCATION_SERVICE) as LocationManager
            if (!lm.isLocationEnabled) return "On this Android version, Bluetooth scanning needs Location turned on."
        }
        return null
    }
    private val scan = object : ScanCallback() {
        override fun onScanResult(type: Int, r: ScanResult) = hear(r.rssi)
        override fun onBatchScanResults(rs: MutableList<ScanResult>) { for (r in rs) hear(r.rssi) }
    }
    private fun hear(rssi: Int) {
        val now = SystemClock.elapsedRealtime()
        main.post { heard.addLast(now to rssi); while (heard.size > 400) heard.removeFirst() }
    }
    @SuppressLint("MissingPermission")
    private fun btBegin() {
        val s = bluetooth?.bluetoothLeScanner ?: throw IllegalStateException("Bluetooth is off")
        heard.clear()
        s.startScan(null, ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).setReportDelay(0).build(), scan)
    }
    @SuppressLint("MissingPermission")
    private fun btEnd() { bluetooth?.bluetoothLeScanner?.stopScan(scan); heard.clear() }
    private fun btValue(): Double {
        val old = SystemClock.elapsedRealtime() - 4000
        while (heard.isNotEmpty() && heard.first().first < old) heard.removeFirst()
        return (heard.maxOfOrNull { it.second } ?: -127).toDouble()
    }

    // ------------------------------------------------------------ Wi-Fi: strength of the network the phone is on, in dBm
    // Not connected is -127. The network's name is not read.
    private val cm get() = act.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val wm get() = act.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    @Volatile private var wifiUp = false
    @Volatile private var wifiRssi = -127
    private val wifiCb = object : ConnectivityManager.NetworkCallback() {
        override fun onCapabilitiesChanged(n: Network, c: NetworkCapabilities) {
            wifiUp = true
            val r = if (Build.VERSION.SDK_INT >= 31) (c.transportInfo as? WifiInfo)?.rssi else null
            wifiRssi = r ?: c.signalStrength.takeIf { it != NetworkCapabilities.SIGNAL_STRENGTH_UNSPECIFIED } ?: wifiRssi
        }
        override fun onLost(n: Network) { wifiUp = false }
    }
    private fun wifiBegin() {
        wifiUp = false; wifiRssi = -127
        cm.registerNetworkCallback(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), wifiCb)
    }
    private fun wifiEnd() = cm.unregisterNetworkCallback(wifiCb)
    @Suppress("DEPRECATION")
    private fun wifiValue(): Double {
        if (!wifiUp) return -127.0
        // The network callback only reports big changes. The connection info, though old, is updated every few seconds.
        val polled = try { wm.connectionInfo?.rssi } catch (e: Exception) { null }
        val rssi = polled?.takeIf { it in -126..-1 } ?: wifiRssi
        return if (rssi in -126..-1) rssi.toDouble() else -127.0
    }

    // ------------------------------------------------------------ mobile signal, in dBm. Without a reading, -140.
    private val tm get() = act.getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
    @Volatile private var cell = -140.0
    private fun cellFrom(s: SignalStrength?) {
        if (s == null) return
        val dbm = s.cellSignalStrengths.map { it.dbm }.filter { it in -140..-20 }.maxOrNull()
        cell = dbm?.toDouble() ?: (-120.0 + s.level * 12.5)   // only bars (0 to 4): spread them over -120 to -70
    }
    private var cellCb: Any? = null
    @Suppress("DEPRECATION")
    private fun cellBegin() {
        cell = -140.0
        cellFrom(tm.signalStrength)
        if (Build.VERSION.SDK_INT >= 31) {
            val cb = object : TelephonyCallback(), TelephonyCallback.SignalStrengthsListener {
                override fun onSignalStrengthsChanged(s: SignalStrength) = cellFrom(s)
            }
            tm.registerTelephonyCallback(act.mainExecutor, cb); cellCb = cb
        } else {
            val cb = object : PhoneStateListener() {
                override fun onSignalStrengthsChanged(s: SignalStrength?) = cellFrom(s)
            }
            tm.listen(cb, PhoneStateListener.LISTEN_SIGNAL_STRENGTHS); cellCb = cb
        }
    }
    @Suppress("DEPRECATION")
    private fun cellEnd() {
        val cb = cellCb ?: return; cellCb = null
        if (Build.VERSION.SDK_INT >= 31 && cb is TelephonyCallback) tm.unregisterTelephonyCallback(cb)
        else if (cb is PhoneStateListener) tm.listen(cb, PhoneStateListener.LISTEN_NONE)
    }
    private fun cellValue() = cell

    // ------------------------------------------------------------ magnetic field (µT, how strong in all directions), light (lux),
    // and air pressure (hPa it has fallen since it was turned on, so going up raises it, about 8 m per hPa)
    private val SENSORS = mapOf("mag" to Sensor.TYPE_MAGNETIC_FIELD, "air" to Sensor.TYPE_PRESSURE, "light" to Sensor.TYPE_LIGHT)
    private val NAMES = mapOf("mag" to "magnetic field", "air" to "air pressure", "light" to "light")
    private val sm get() = act.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val sensed = mutableMapOf<String, Double>()
    private val listening = mutableMapOf<String, SensorEventListener>()
    private var air0: Double? = null
    private fun senseBegin(kind: String) {
        val sensor = sm.getDefaultSensor(SENSORS.getValue(kind)) ?: throw IllegalStateException("no sensor")
        val l = object : SensorEventListener {
            override fun onSensorChanged(e: SensorEvent) {
                val v = e.values
                sensed[kind] = when (kind) {
                    "mag" -> Math.sqrt((v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).toDouble())
                    "air" -> { val p = v[0].toDouble(); val start = air0 ?: p.also { air0 = it }; start - p }
                    else -> v[0].toDouble()
                }
            }
            override fun onAccuracyChanged(s: Sensor, a: Int) {}
        }
        sm.registerListener(l, sensor, SensorManager.SENSOR_DELAY_UI, main)
        listening[kind] = l
    }
    private fun senseEnd(kind: String) { listening.remove(kind)?.let { sm.unregisterListener(it) }; sensed.remove(kind) }
}
