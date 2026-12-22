/* [General Settings] */

// How many slots do you want in total?
number_of_slots = 5; 

// Number of tall loops starting from the left
tall_count = 2; 

// Overall height of the tall loops (mm)
tall_height = 75.0; 

// Overall height of the short loops (mm)
short_height = 55.0; 

// Ribbon wall thickness (mm)
thickness = 5.0; 

/* [Slot Widths] */

// Width of slot 1 (mm)
slot_1_width = 20.0; 

// Width of slot 2 (mm)
slot_2_width = 25.0; 

// Width of slot 3 (mm)
slot_3_width = 20.0; 

// Width of slot 4 (mm)
slot_4_width = 20.0; 

// Width of slot 5 (mm)
slot_5_width = 20.0; 

// Width of slot 6 (mm)
slot_6_width = 20.0; 

// Width of slot 7 (mm)
slot_7_width = 20.0; 

// Width of slot 8 (mm)
slot_8_width = 20.0; 

/* [Fine Tuning] */

// Gap distance of the downward-facing top loops (mm)
top_gap = 5.0; 

// Extrusion depth / length of the entire part (mm)
depth = 100.0; 

/* [Hidden] */
$fn = 40;
chamfer_size = 1.0; // Hardcoded 1mm 45-degree chamfer
chamfer_fn = 24;
// Largest slot-bottom radius (mm). Wider slots get a flat bottom between two
// rounded corners, matching the 3D preview on the configurator page.
max_bottom_radius = 15.0;

all_widths = [slot_1_width, slot_2_width, slot_3_width, slot_4_width, slot_5_width, slot_6_width, slot_7_width, slot_8_width];

slot_widths = [ for (i = [0 : number_of_slots - 1]) all_widths[i] ];

num_slots = len(slot_widths);
total_tops = num_slots + 1;
total_walls = total_tops * 2;

// Recursive function to calculate the exact X-position of every wall
function get_x(n, widths, tgap, thk) = 
    (n == 0) ? 0 :
    (n % 2 == 1) ? get_x(n-1, widths, tgap, thk) + thk + tgap :
    get_x(n-1, widths, tgap, thk) + thk + widths[floor(n/2)-1];

// --- Modules ---

module half_ring(r, t, top=true) {
    difference() {
        circle(r);
        circle(r - t);
        if (top) {
            translate([-r - 0.1, -r - 0.1]) square([2*r + 0.2, r + 0.1]);
        } else {
            translate([-r - 0.1, 0]) square([2*r + 0.2, r + 0.1]);
        }
    }
}

// Bottom bend of a slot of width w, centred on x = 0 and resting on y = 0.
// Up to 2 * rmax wide it is a plain half ring; wider slots keep corners of
// radius rmax joined by a flat bottom.
module bottom_bend(w, t, rmax) {
    r = min(w / 2, rmax);
    c = w / 2 - r;
    difference() {
        hull() for (s = [-1, 1]) translate([s * c, r + t]) circle(r + t);
        hull() for (s = [-1, 1]) translate([s * c, r + t]) circle(r);
        translate([-w / 2 - t - 0.1, r + t]) square([w + 2 * t + 0.2, r + t + 0.1]);
    }
}

module corrugated_profile() {
    union() {
        // 1. Vertical Walls
        for (i = [0 : total_walls - 1]) let(
            top_bend_idx = floor(i / 2),
            // Calculate straight wall height by subtracting the top curve's radius from your total height
            h = ((top_bend_idx < tall_count) ? tall_height : short_height) - ((top_gap / 2) + thickness),
            x_pos = get_x(i, slot_widths, top_gap, thickness),
            
            bottom_bend_idx = floor((i - 1) / 2),
            bottom_r_out = (i == 0 || i == total_walls - 1) ? 0 : 
                           min(slot_widths[bottom_bend_idx] / 2, max_bottom_radius) + thickness,
            
            y_start = (i == 0 || i == total_walls - 1) ? 0 : bottom_r_out - 0.1,
            y_end = h + 0.1
        ) {
            translate([x_pos, y_start])
                square([thickness, y_end - y_start]);
        }
        
        // 2. Top U-Bends
        for (b = [0 : total_tops - 1]) let(
            // Apply the same subtraction so the arch perfectly caps the new wall height
            h = ((b < tall_count) ? tall_height : short_height) - ((top_gap / 2) + thickness),
            r_in = top_gap / 2,
            r_out = r_in + thickness,
            x_left_wall = get_x(2*b, slot_widths, top_gap, thickness),
            x_center = x_left_wall + thickness + r_in
        ) {
            translate([x_center, h])
                half_ring(r_out, thickness, top=true);
        }
        
        // 3. Bottom U-Bends
        for (k = [0 : num_slots - 1]) let(
            gap = slot_widths[k],
            x_left_wall = get_x(2*k + 1, slot_widths, top_gap, thickness),
            x_center = x_left_wall + thickness + gap / 2
        ) {
            translate([x_center, 0])
                bottom_bend(gap, thickness, max_bottom_radius);
        }
    }
}

// --- 3D Assembly Wrapper ---
module build_final_model() {
    if (preview_mode) {
        // Fast render: Simple extrusion, but forces 2D 45-degree chamfers on the sharp feet
        linear_extrude(height = depth, convexity = 10)
            offset(delta = chamfer_size, chamfer = true)
                offset(delta = -chamfer_size)
                    corrugated_profile();
    } else {
        // Final render: Triple-offset math plus a 3D Minkowski cone creates perfect 45-degree edges everywhere
        minkowski() {
            translate([0, 0, chamfer_size])
                linear_extrude(height = depth - 2 * chamfer_size, convexity = 10)
                    offset(delta = -chamfer_size) 
                        offset(delta = chamfer_size, chamfer = true)
                            offset(delta = -chamfer_size)
                                corrugated_profile();
            
            // The 45-degree chamfering tool (a 3D double-cone)
            union() {
                cylinder(r1 = chamfer_size, r2 = 0, h = chamfer_size, $fn = chamfer_fn);
                translate([0, 0, -chamfer_size])
                    cylinder(r1 = 0, r2 = chamfer_size, h = chamfer_size, $fn = chamfer_fn);
            }
        }
    }
}

/* [Render Mode] */
// Set to TRUE only if the editor lags. FALSE generates the actual 45-degree chamfers!
preview_mode = false; 

build_final_model();