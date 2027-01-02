// Controls that are deliberately not events by their attributes, each with its reason. The
// completeness tests fail on a control without `data-event` that matches none of these.
export const NOT_ACTIONS = [
  {
    selector: "[data-tracked]",
    why: "its action is sent from code at the place that performs it, or observed from the playback's own state (the reporter): data-tracked names the event",
  },
  {
    selector: "[data-usage-switch]",
    why: "the switch that turns statistics off: nothing is sent about it",
  },
  {
    selector: "#feedback input, #feedback textarea, #feedback summary",
    why: "the form's own fields: what is typed is never sent, and the form's sending is the event",
  },
  {
    selector: "#bar-share input",
    why: "a link shown to be copied by hand: the share button's press is the event",
  },
  {
    selector: "#resources .chosen",
    why: "opens the figures that a mouse sees by pointing: counted on touch alone it would say little",
  },
  {
    selector: "#bar .extra",
    why: "a button of a part or of the page around the player: whose it is tells what it did",
  },
  {
    selector: "[data-marks]",
    why: "a group of marks switched on or off: the groups are their owner's, and no setting is kept",
  },
];
