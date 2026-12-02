package `fun`.upup.musicfree.mpvplayer

import dev.jdtech.mpv.MPVLib
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.assertEquals

/** Only the test player uses this proxy. The fixture never resolves a real media host. */
internal object FixtureMediaOrigin {
    private const val HOST = "musicfree-media.invalid"

    fun url(path: String) = "http://$HOST$path"

    fun routePlayer(engine: MPVLib, server: MockWebServer) {
        val proxy = "http://127.0.0.1:${server.port}"
        engine.setPropertyString("http-proxy", proxy)
        assertEquals(proxy, engine.getPropertyString("http-proxy"))
    }

    fun accepts(request: RecordedRequest, path: String): Boolean {
        val target = request.requestLine.split(' ').getOrNull(1)
        val expected = url(path).toHttpUrlOrNull()
        return request.getHeader("Host") in setOf(HOST, "$HOST:80") &&
            (target == path || target?.toHttpUrlOrNull() == expected)
    }
}
