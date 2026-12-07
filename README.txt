Explore Temps for Google Flights (v1.3)
=======================================
Install / update:
1. Unzip this folder somewhere permanent (replace the old folder if updating).
2. In Chrome, go to chrome://extensions and turn on "Developer mode" (top right).
3. Click "Load unpacked" and choose the explore-temps folder
   (or press the reload icon on the existing card if you replaced the folder).
4. Open https://www.google.com/travel/explore.

Temperature chips appear next to destinations in the list and under labels on the map.
With "My search dates" selected, the month comes from each destination's trip dates,
then from your search bar (e.g. "1 week in November"), then defaults to next month.
Pick a specific month in the panel (bottom left) to override. Hover a list chip for all 12 months.

A 🍔 chip after each temperature shows the Big Mac price in US$ for that destination's country,
in both the list and the map labels. Green = cheaper than the US (by 25%+), grey = about the same,
red = dearer. Hover a list chip for the local price. Turn it off with the panel checkbox.

Data: Open-Meteo historical weather, averaged over 2021–2025, cached per city.
      The Economist's Big Mac index (github.com/TheEconomist/big-mac-data), latest survey, refreshed weekly.
      Eurozone countries share the "Euro area" price; countries not in the index show no chip.
