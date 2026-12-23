// Audit of every row of BAR's settings window: what changing it does in the page.
// Status: page (option-settings.mjs), bar (admitted panels act on it), unknown, later, none.
// Effort for later: S existing feature setting, M renderer or page feature, L new rendering system.
// Columns: id | tab | status | effort | note. Effort - is none.

const ROWS = `
preset                                | gfx           | page    | - | the quality preset (low/medium/high)
sndvolmaster                          | sound         | page    | - | the page master and effects volume
sndvolbattle                          | sound         | page    | - | the page master and effects volume
keylayout                             | control       | page    | - | the page starts it from the keyboard the browser reports (Chromium); a change in the window shows at the next start
screenedgemove                        | control       | page    | - | the screen edge pan and its band
screenedgemovewidth                   | control       | page    | - | the screen edge pan and its band
cameramovespeed                       | control       | page    | - | the camera keys and screen edge pan speed
scrollspeed                           | control       | page    | - | the wheel zoom speed and direction
scrollinverse                         | control       | page    | - | the wheel zoom speed and direction
invertmouse                           | control       | page    | - | drag-tilt direction of the camera
minimap_maxheight                     | ui            | page    | - | the minimap height
uniticon_scaleui                      | ui            | page    | - | the icon rule
uniticon_distance                     | ui            | page    | - | the icon rule
healthbarsscale                       | ui            | page    | - | health bar scale and thickness
healthbarsheight                      | ui            | page    | - | health bar scale and thickness
radarrange                            | ui            | page    | - | the page range toggles
sonarrange                            | ui            | page    | - | the page range toggles
losrange                              | ui            | page    | - | the page range toggles
attackrange                           | ui            | page    | - | the page range toggles
defrange                              | ui            | page    | - | the page range toggles
gridmenu_alwaysreturn                 | control       | bar     | - | Grid menu behaviour
gridmenu_autoselectfirst              | control       | bar     | - | Grid menu behaviour
gridmenu_labbuildmode                 | control       | bar     | - | Grid menu behaviour
gridmenu_ctrlkeymodifier              | control       | bar     | - | Grid menu behaviour
gridmenu_shiftkeymodifier             | control       | bar     | - | Grid menu behaviour
uiscale                               | ui            | bar     | - | BAR scales/fades its panels (looked at: scale 1.3)
guiopacity                            | ui            | bar     | - | BAR scales/fades its panels (looked at: scale 1.3)
buildmenu_bottom                      | ui            | bar     | - | Grid menu
buildmenu_maxposy                     | ui            | bar     | - | Grid menu
buildmenu_prices                      | ui            | bar     | - | Grid menu
buildmenu_groupicon                   | ui            | bar     | - | Grid menu
buildmenu_radaricon                   | ui            | bar     | - | Grid menu
ordermenu_bottompos                   | ui            | bar     | - | Order menu
ordermenu_colorize                    | ui            | bar     | - | Order menu
ordermenu_hideset                     | ui            | bar     | - | Order menu
info_buildlist                        | ui            | bar     | - | Info panel
info_mappos                           | ui            | bar     | - | Info panel
advplayerlist_country                 | ui            | bar     | - | Players list
advplayerlist_scale                   | ui            | bar     | - | Players list
advplayerlist_rank                    | ui            | bar     | - | Players list
advplayerlist_skill                   | ui            | bar     | - | Players list
advplayerlist_cpuping                 | ui            | bar     | - | Players list
advplayerlist_income                  | ui            | bar     | - | Players list
topbar_hidebuttons                    | ui            | bar     | - | Top bar (not looked at)
unitgroups                            | ui            | bar     | - | switches BAR's widget on or off
idlebuilders                          | ui            | bar     | - | switches BAR's widget on or off
singleplayerpause                     | game          | bar     | - | the engine pauses while the window is open
simpleteamcolors                      | accessibility | unknown | - | BAR's team colour gadget runs in the engine and the renderer reads the engine's team colours: not looked at
simpleteamcolors_reset                | accessibility | unknown | - | BAR's team colour gadget runs in the engine and the renderer reads the engine's team colours: not looked at
simpleteamcolors_use_gradient         | accessibility | unknown | - | BAR's team colour gadget runs in the engine and the renderer reads the engine's team colours: not looked at
simpleteamcolors_player               | accessibility | unknown | - | BAR's team colour gadget runs in the engine and the renderer reads the engine's team colours: not looked at
simpleteamcolors_ally                 | accessibility | unknown | - | BAR's team colour gadget runs in the engine and the renderer reads the engine's team colours: not looked at
simpleteamcolors_enemy                | accessibility | unknown | - | BAR's team colour gadget runs in the engine and the renderer reads the engine's team colours: not looked at
cas_sharpness                         | gfx           | later   | M | post-process colour pass in the renderer
sepiatone_gamma                       | gfx           | later   | M | post-process colour pass in the renderer
sepiatone_saturation                  | gfx           | later   | M | post-process colour pass in the renderer
sepiatone_contrast                    | gfx           | later   | M | post-process colour pass in the renderer
sepiatone_sepia                       | gfx           | later   | M | post-process colour pass in the renderer
sepiatone_shadeui                     | gfx           | later   | M | post-process colour pass in the renderer
shadowslider                          | gfx           | later   | M | shadow quality: the renderer has no per-row shadow setting (the preset decides)
lighteffects                          | gfx           | later   | L | deferred lights: the renderer has none
lighteffects_headlights               | gfx           | later   | L | deferred lights: the renderer has none
lighteffects_buildlights              | gfx           | later   | L | deferred lights: the renderer has none
lighteffects_brightness               | gfx           | later   | L | deferred lights: the renderer has none
lighteffects_screenspaceshadows       | gfx           | later   | L | deferred lights: the renderer has none
lighteffects_nanoparticlelights       | gfx           | later   | L | deferred lights: the renderer has none
darkenmap                             | gfx           | later   | L | deferred lights: the renderer has none
featuredrawdist                       | gfx           | later   | S | feature (wreck, tree) draw distance in the renderer
losopacity                            | gfx           | page    | - | how strongly the fog darkens the ground, from BAR's saved widget data
fogdiaglines                          | gfx           | later   | S | fog of war opacity and lines in the renderer
fogdiaglines_blur                     | gfx           | later   | S | fog of war opacity and lines in the renderer
water                                 | gfx           | later   | S | water quality alone: the preset decides
decals                                | gfx           | later   | S | particle and decal budgets of the renderer's effects
particles                             | gfx           | later   | S | particle and decal budgets of the renderer's effects
sndvolgeneral                         | sound         | page    | - | the general sound channel's volume
sndvolui                              | sound         | page    | - | the interface sound channel's volume
sndunitsound                          | sound         | later   | S | per-category volumes: the mixer has master and effects only
sndairabsorption                      | sound         | later   | S | attenuation.mjs has a model; mapping its factors
sndzoomvolume                         | sound         | later   | S | attenuation.mjs has a model; mapping its factors
muteoffscreen                         | sound         | later   | S | attenuation.mjs has a model; mapping its factors
gridmenu                              | control       | later   | S | switching to the old build menu: only the Grid menu is loaded
cursorsize                            | control       | later   | S | the page's cursors (cursors/) take a size
doubleclicktime                       | control       | page    | - | the double click time of the unit kind selection
dragthreshold                         | control       | page    | - | how far a press may move and still be a click
middleclicktoggle                     | control       | later   | S | camera and formation details of the page
mincamheight                          | control       | page    | - | the camera's nearest zoom
camerapanspeed                        | control       | later   | S | camera and formation details of the page
zoomtocursor                          | control       | page    | - | the wheel zooming in keeps the ground under the pointer
zoomfromcursor                        | control       | page    | - | the wheel zooming out keeps the ground under the pointer
drag_multicommand_shift               | control       | later   | S | camera and formation details of the page
minimap_minimized                     | ui            | page    | - | folds the page's minimap away
uniticon_hidewithui                   | ui            | later   | S | the page's hide-the-UI key does not hide icons
teamplatter_opacity                   | ui            | later   | S | the renderer's selection rings and spotters take opacity
teamplatter_skipownteam               | ui            | later   | S | the renderer's selection rings and spotters take opacity
enemyspotter_opacity                  | ui            | later   | S | the renderer's selection rings and spotters take opacity
selectedunits_opacity                 | ui            | page    | - | the selection rings' opacity, from BAR's saved widget data
selectedunits_teamcoloropacity        | ui            | later   | S | the renderer's selection rings and spotters take opacity
highlightselunits                     | ui            | later   | S | the renderer's selection rings and spotters take opacity
highlightunit                         | ui            | later   | S | the renderer's selection rings and spotters take opacity
metalspots_values                     | ui            | page    | - | the metal spots' values toggle
metalspots_metalviewonly              | ui            | later   | S | the page draws metal spots with their values together
displaydps                            | ui            | later   | S | BAR's DPS display of the info panel
radarrangeopacity                     | ui            | page    | - | the radar rings' opacity
sonarrangeopacity                     | ui            | page    | - | the sonar rings' opacity
jammerrangeopacity                    | ui            | page    | - | the jammer rings' opacity
losrangeopacity                       | ui            | page    | - | the sight rings' opacity
losrangeteamcolors                    | ui            | later   | S | ring opacity of the page's range rings
defrange_allyair                      | ui            | page    | - | which defences' rings show
defrange_allyground                   | ui            | page    | - | which defences' rings show
defrange_allynuke                     | ui            | later   | M | the page's defence rings do not tell nuke or long-range cannon weapons apart
defrange_allylrpc                     | ui            | later   | M | the page's defence rings do not tell nuke or long-range cannon weapons apart
defrange_enemyair                     | ui            | page    | - | which defences' rings show
defrange_enemyground                  | ui            | page    | - | which defences' rings show
defrange_enemynuke                    | ui            | later   | M | the page's defence rings do not tell nuke or long-range cannon weapons apart
defrange_enemylrpc                    | ui            | later   | M | the page's defence rings do not tell nuke or long-range cannon weapons apart
smartselect_includebuildings          | game          | later   | S | the page's box select has fixed rules
smartselect_includebuilders           | game          | later   | S | the page's box select has fixed rules
smartselect_includeresurrectors       | game          | later   | S | the page's box select has fixed rules
smartselect_includeantinuke           | game          | later   | S | the page's box select has fixed rules
smartselect_includeradar              | game          | later   | S | the page's box select has fixed rules
smartselect_includejammer             | game          | later   | S | the page's box select has fixed rules
autogroup_immediate                   | game          | bar     | - | BAR's autogroup widget, which runs
autogroup_persist                     | game          | bar     | - | BAR's autogroup widget, which runs
display                               | gfx           | none    | - | the browser owns the screen and its refresh rate
resolution                            | gfx           | none    | - | the browser owns the screen and its refresh rate
vsync                                 | gfx           | none    | - | the browser owns the screen and its refresh rate
vsync_fraction                        | gfx           | none    | - | the browser owns the screen and its refresh rate
limitidlefps                          | gfx           | none    | - | the browser owns the screen and its refresh rate
msaa                                  | gfx           | none    | - | engine shading and post effects: the page has its own renderer
advmapshading                         | gfx           | none    | - | engine shading and post effects: the page has its own renderer
cusgl4                                | gfx           | none    | - | engine shading and post effects: the page has its own renderer
bloomdeferredbrightness               | gfx           | none    | - | engine shading and post effects: the page has its own renderer
dominion_height_opacity               | gfx           | none    | - | a game mode the skirmish does not have
decalsgl4_lifetime                    | gfx           | none    | - | engine shading and post effects: the page has its own renderer
fogmult                               | gfx           | none    | - | engine shading and post effects: the page has its own renderer
dof_autofocus                         | gfx           | none    | - | engine shading and post effects: the page has its own renderer
dof_fstop                             | gfx           | none    | - | engine shading and post effects: the page has its own renderer
limitoffscreenfps                     | gfx           | none    | - | switches a widget the page does not run
sepiatone                             | gfx           | none    | - | switches a widget the page does not run
ssao                                  | gfx           | none    | - | switches a widget the page does not run
bloomdeferred                         | gfx           | none    | - | switches a widget the page does not run
distortioneffects                     | gfx           | none    | - | switches a widget the page does not run
mapedgeextension                      | gfx           | none    | - | switches a widget the page does not run
decalsgl4                             | gfx           | none    | - | switches a widget the page does not run
grass                                 | gfx           | none    | - | switches a widget the page does not run
snow                                  | gfx           | none    | - | switches a widget the page does not run
clouds                                | gfx           | none    | - | switches a widget the page does not run
dof                                   | gfx           | none    | - | switches a widget the page does not run
allycursors                           | ui            | none    | - | switches a widget the page does not run
commandsfx                            | ui            | none    | - | switches a widget the page does not run
buildinggrid                          | ui            | none    | - | switches a widget the page does not run
startpositionsuggestions              | ui            | none    | - | switches a widget the page does not run
spectator_hud                         | ui            | none    | - | switches a widget the page does not run
snddevice                             | sound         | none    | - | the browser owns the audio device
console_chatvolume                    | sound         | unknown | - | BAR's chat panel plays its beep at it: not listened to
mapmarkvolume                         | sound         | none    | - | chat and map-mark sounds: not played
sndvolmusic                           | sound         | page    | - | BAR's music widget plays at it; the page keeps it for the next game
soundtrackNew                         | sound         | bar     | - | BAR's music widget picks the tracks by it; the page plays them
soundtrackRaptors                     | sound         | bar     | - | BAR's music widget picks the tracks by it; the page plays them
soundtrackScavengers                  | sound         | bar     | - | BAR's music widget picks the tracks by it; the page plays them
soundtrackAprilFools                  | sound         | bar     | - | BAR's music widget picks the tracks by it; the page plays them
soundtrackAprilFoolsPostEvent         | sound         | bar     | - | BAR's music widget picks the tracks by it; the page plays them
soundtrackHalloween                   | sound         | bar     | - | BAR's music widget picks the tracks by it; the page plays them
soundtrackHalloweenPostEvent          | sound         | bar     | - | BAR's music widget picks the tracks by it; the page plays them
soundtrackXmas                        | sound         | bar     | - | BAR's music widget picks the tracks by it; the page plays them
soundtrackXmasPostEvent               | sound         | bar     | - | BAR's music widget picks the tracks by it; the page plays them
soundtrackCustom                      | sound         | none    | - | custom tracks: the browser has no music folder
soundtrackInterruption                | sound         | bar     | - | BAR's music widget picks the tracks by it; the page plays them
soundtrackFades                       | sound         | bar     | - | BAR's music widget picks the tracks by it; the page plays them
notifications_set                     | notif         | none    | - | voice notifications: the widget is not run
notifications_messages                | notif         | none    | - | voice notifications: the widget is not run
notifications_spoken                  | notif         | none    | - | voice notifications: the widget is not run
notifications_volume                  | notif         | none    | - | voice notifications: the widget is not run
notifications_substitute              | notif         | none    | - | voice notifications: the widget is not run
notifications_refresh                 | notif         | none    | - | voice notifications: the widget is not run
keybindings                           | control       | none    | - | needs BAR's widget to rebuild its key lists live (a reload would): not looked at
hwcursor                              | control       | none    | - | the browser owns the pointer
setcamera_bugfix                      | control       | none    | - | the engine camera modes: the page has its own orbit camera
containmouse                          | control       | none    | - | the browser owns the pointer
screenedgemovedynamic                 | control       | none    | - | the page's screen edge always fades its speed
camera                                | control       | none    | - | the engine camera modes: the page has its own orbit camera
springcamheightmode                   | control       | none    | - | the engine camera modes: the page has its own orbit camera
camerashake                           | control       | none    | - | the engine camera modes: the page has its own orbit camera
smoothingmode                         | control       | none    | - | the engine camera modes: the page has its own orbit camera
camerasmoothness                      | control       | none    | - | the engine camera modes: the page has its own orbit camera
lockcamera_transitiontime             | control       | none    | - | spectating other players
allyselunits_select                   | control       | none    | - | spectating other players
lockcamera_hideenemies                | control       | none    | - | spectating other players
lockcamera_los                        | control       | none    | - | spectating other players
language                              | ui            | none    | - | needs BAR's language widget and a reload: the page is English
language_english_unit_names           | ui            | none    | - | needs BAR's language widget and a reload: the page is English
minimapleftclick                      | ui            | none    | - | the minimap is the page's own
minimaprotation                       | ui            | none    | - | the minimap is the page's own
pip_altkeyzoom                        | ui            | none    | - | the minimap is the page's own
pip_commandfx                         | ui            | none    | - | the minimap is the page's own
pip_minimapunits                      | ui            | none    | - | the minimap is the page's own
pip_engine_fallback_threshold         | ui            | none    | - | the minimap is the page's own
musicplayer                           | ui            | bar     | - | BAR's music widget shows or hides its controls
displayselectedname                   | ui            | none    | - | player camera, map drawing: widgets the skirmish does not run
console_fontsize                      | ui            | bar     | - | BAR's chat panel
console_backgroundopacity             | ui            | bar     | - | BAR's chat panel
console_hidespecchat                  | ui            | bar     | - | BAR's chat panel
console_hidespecchatplayer            | ui            | bar     | - | BAR's chat panel
autoeraser_erasetime                  | ui            | none    | - | player camera, map drawing: widgets the skirmish does not run
widgetselector                        | ui            | none    | - | BAR's developer tools: not loaded
cursorlight                           | ui            | none    | - | deferred cursor light: the renderer has no deferred lights
cursorlight_lightradius               | ui            | none    | - | deferred cursor light: the renderer has no deferred lights
cursorlight_lightstrength             | ui            | none    | - | deferred cursor light: the renderer has no deferred lights
allycursors_spectatorname             | ui            | none    | - | ally cursors, name tags, command FX: not drawn in a skirmish
allycursors_lights                    | ui            | none    | - | ally cursors, name tags, command FX: not drawn in a skirmish
nametags_rank                         | ui            | none    | - | ally cursors, name tags, command FX: not drawn in a skirmish
commandsfxuseteamcolorswhenspec       | ui            | none    | - | ally cursors, name tags, command FX: not drawn in a skirmish
spectator_hud_size                    | ui            | none    | - | spectator HUD: a widget the skirmish does not run
spectator_hud_config                  | ui            | none    | - | spectator HUD: a widget the skirmish does not run
spectator_hud_metric_metalIncome      | ui            | none    | - | spectator HUD: a widget the skirmish does not run
spectator_hud_metric_energyIncome     | ui            | none    | - | spectator HUD: a widget the skirmish does not run
spectator_hud_metric_buildPower       | ui            | none    | - | spectator HUD: a widget the skirmish does not run
spectator_hud_metric_metalProduced    | ui            | none    | - | spectator HUD: a widget the skirmish does not run
spectator_hud_metric_energyProduced   | ui            | none    | - | spectator HUD: a widget the skirmish does not run
spectator_hud_metric_metalExcess      | ui            | none    | - | spectator HUD: a widget the skirmish does not run
spectator_hud_metric_energyExcess     | ui            | none    | - | spectator HUD: a widget the skirmish does not run
spectator_hud_metric_armyValue        | ui            | none    | - | spectator HUD: a widget the skirmish does not run
spectator_hud_metric_defenseValue     | ui            | none    | - | spectator HUD: a widget the skirmish does not run
spectator_hud_metric_utilityValue     | ui            | none    | - | spectator HUD: a widget the skirmish does not run
spectator_hud_metric_economyValue     | ui            | none    | - | spectator HUD: a widget the skirmish does not run
spectator_hud_metric_damageDealt      | ui            | none    | - | spectator HUD: a widget the skirmish does not run
supersample                           | ui            | none    | - | the page draws the panels at the screen's own resolution
buildinggridopacity                   | ui            | none    | - | the building grid: a widget the page does not run
pip_history                           | ui            | none    | - | the minimap is the page's own
devui                                 | ui            | none    | - | BAR's developer tools: not loaded
devmode                               | ui            | none    | - | BAR's developer tools: not loaded
networksmoothing                      | game          | bar     | - | how the engine takes a battle's packets
anonymous_r                           | accessibility | none    | - | anonymous mode: not a skirmish feature
anonymous_g                           | accessibility | none    | - | anonymous mode: not a skirmish feature
anonymous_b                           | accessibility | none    | - | anonymous mode: not a skirmish feature
`;

function rowOf(line) {
  const [id, tab, status, effort, note] = line.split("|").map((cell) => cell.trim());
  return {
    id,
    tab,
    status,
    note,
    effort: effort === "-" ? "" : effort,
  };
}

export const AUDIT = ROWS.trim().split("\n").map(rowOf);
