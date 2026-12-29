{
    "name": "New Year Fireworks",
    "version": "19.0.1.1.0",
    "category": "Web",
    "summary": "New Year fireworks and a golden glitter year over Odoo, a few times a minute, with an on / off button in the top bar.",
    "description": """
New Year Fireworks
==================
Rockets go up and burst into coloured sparks, and the new year (for example 2027) appears
in golden glitter, forms, sparkles and falls away. A short show plays a few times a minute.

* One canvas over the page that never takes a click; nothing runs between two shows.
* A button in the top bar turns it on / off (remembered in each browser).
* On by default from 20 December to 15 January; off by default the rest of the year.
* The year is worked out by itself: in December it shows the coming year.
* Stops while the browser tab is hidden and for users who asked for less motion.
""",
    "author": "Softweb Smart Solution",
    "website": "https://www.softweb.lk",
    "support": "info@softweb.lk",
    "license": "LGPL-3",
    "depends": ["web"],
    "images": ["static/description/main_screenshot.png"],
    "assets": {
        "web.assets_backend": [
            "web_new_year/static/src/fireworks/*",
        ],
    },
    "installable": True,
    "application": False,
}
