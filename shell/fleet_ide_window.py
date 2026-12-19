#!/usr/bin/env python3
"""Fleet IDE native window: a minimal GTK3 + WebKit2GTK 4.1 shell.

Nothing else lives here: it opens one local page and stays out of the way.
Env: FLEET_IDE_URL (default http://127.0.0.1:4780/), FLEET_IDE_TRACE=1 logs timings.
"""
from __future__ import annotations

import os
import sys
import time

# Fewer GPU/compositing buffers: measured lower WebKit web-process RSS on this machine.
os.environ.setdefault("WEBKIT_DISABLE_COMPOSITING_MODE", "1")
os.environ.setdefault("WEBKIT_DISABLE_DMABUF_RENDERER", "1")

START = time.monotonic()
TRACE = os.environ.get("FLEET_IDE_TRACE") == "1"


def trace(msg: str) -> None:
    if TRACE:
        print(f"[window +{int((time.monotonic() - START) * 1000)}ms] {msg}", flush=True)


try:
    import gi
except Exception as exc:  # pragma: no cover
    print("Fleet IDE needs PyGObject (python3-gi): " + str(exc), file=sys.stderr)
    sys.exit(1)

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gtk, Gdk, WebKit2  # noqa: E402

URL = os.environ.get("FLEET_IDE_URL", "http://127.0.0.1:4780/")
LOCAL_HOSTS = ("127.0.0.1", "localhost")


class FleetWindow(Gtk.Window):
    def __init__(self, url: str):
        super().__init__(title="Fleet")
        self.url = url
        self.set_default_size(1440, 920)
        self.set_size_request(940, 620)

        rgba = Gdk.RGBA()
        rgba.parse("#050508")
        self.override_background_color(Gtk.StateFlags.NORMAL, rgba)

        self.web = WebKit2.WebView()
        settings = self.web.get_settings()
        settings.set_enable_javascript(True)
        settings.set_enable_developer_extras(True)
        settings.set_allow_universal_access_from_file_urls(False)
        try:
            self.web.set_background_color(rgba)
        except Exception:
            pass

        self.web.connect("decide-policy", self._on_decide_policy)
        self.web.connect("notify::title", self._on_title)
        self.web.connect("load-changed", self._on_load_changed)
        self.web.load_uri(url)

        self.add(self.web)
        self.connect("delete-event", self._on_delete)
        self.connect("key-press-event", self._on_key)
        trace("window built")

    def _on_delete(self, *_args):
        Gtk.main_quit()
        return False

    def _on_key(self, _widget, event):
        # F11 toggles fullscreen; Ctrl+W closes.
        state = event.state & Gtk.accelerator_get_default_mod_mask()
        key = Gdk.keyval_name(event.keyval) or ""
        if key == "F11":
            win = self.get_window()
            if win is not None:
                if self.get_window().get_state() & Gdk.WindowState.FULLSCREEN:
                    self.unfullscreen()
                else:
                    self.fullscreen()
            return True
        if key.lower() == "w" and state & Gdk.ModifierType.CONTROL_MASK:
            self.close()
            return True
        return False

    def _on_title(self, *_args):
        title = self.web.get_title()
        if title:
            self.set_title(title)
            trace("title: " + title)

    def _on_load_changed(self, _web, event):
        if event == WebKit2.LoadEvent.FINISHED:
            trace("load finished")

    def _on_decide_policy(self, _web, decision, decision_type):
        if decision_type == WebKit2.PolicyDecisionType.NAVIGATION_ACTION:
            uri = decision.get_navigation_action().get_request().get_uri() or ""
            allowed = uri.startswith("data:") or uri.startswith("about:") or any(
                uri.startswith(f"http://{h}:") or uri.startswith(f"https://{h}:") for h in LOCAL_HOSTS
            )
            if not allowed and (uri.startswith("http://") or uri.startswith("https://")):
                try:
                    Gtk.show_uri_on_window(self, uri, Gdk.CURRENT_TIME)
                except Exception:
                    pass
                decision.ignore()
                return True
        return False


def main() -> int:
    win = FleetWindow(URL)
    win.show_all()
    trace("window shown")
    Gtk.main()
    return 0


if __name__ == "__main__":
    sys.exit(main())
