//! The drawing tools that the sheet and the map share: strokes and flood fill. They work on a grid
//! of cells, which are pixels on the sheet and tiles on the map.

/// What a finger does on the sheet or the map.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Tool {
    Draw,
    Erase,
    Fill,
}

impl Tool {
    /// The tools in the order of the page's numbers.
    pub(crate) const ALL: [Self; 3] = [Self::Draw, Self::Erase, Self::Fill];
}

/// A point at the page's coordinates, pulled close enough to the canvas that walking to it is
/// cheap and no arithmetic can overflow.
pub(crate) fn point(x: i32, y: i32) -> Point {
    (x.clamp(-REACH, REACH), y.clamp(-REACH, REACH))
}

/// The cells of a one cell wide line from `from` to `to`, both included, in order.
pub(crate) fn stroke(from: Point, to: Point) -> impl Iterator<Item = Point> {
    let (dx, dy) = ((to.0 - from.0).abs(), -(to.1 - from.1).abs());
    let (sx, sy) = ((to.0 - from.0).signum(), (to.1 - from.1).signum());
    let mut error = dx + dy;
    std::iter::successors(Some(from), move |&(mut x, mut y)| {
        if (x, y) == to {
            return None;
        }
        let doubled = 2 * error;
        if doubled >= dy {
            error += dy;
            x += sx;
        }
        if doubled <= dx {
            error += dx;
            y += sy;
        }
        Some((x, y))
    })
}

/// The cells of the area of equal values around `start`, on a `width` by `height` canvas.
pub(crate) fn flood(
    (width, height): (i32, i32),
    start: Point,
    value: impl Fn(Point) -> u8,
) -> Vec<Point> {
    let on_canvas = |(x, y): Point| (0..width).contains(&x) && (0..height).contains(&y);
    if !on_canvas(start) {
        return Vec::new();
    }

    let target = value(start);
    let mut seen = vec![false; (width * height) as usize];
    let mut stack = vec![start];
    let mut area = Vec::new();
    while let Some((x, y)) = stack.pop() {
        if !on_canvas((x, y)) || value((x, y)) != target {
            continue;
        }
        let index = (y * width + x) as usize;
        if seen[index] {
            continue;
        }
        seen[index] = true;
        area.push((x, y));
        stack.extend([(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]);
    }
    area
}

/// A cell, counted from the top left of the canvas. It can be off the canvas.
pub(crate) type Point = (i32, i32);

/// How far from the canvas's corner a point can be.
const REACH: i32 = 1024;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stroke_between_far_off_points_is_short() {
        let from = point(i32::MIN, i32::MIN);
        let to = point(i32::MAX, i32::MAX);
        assert_eq!(stroke(from, to).count(), 2 * REACH as usize + 1);
    }

    #[test]
    fn a_stroke_has_no_gaps_and_ends_where_it_should() {
        let cells: Vec<Point> = stroke((0, 0), (5, 2)).collect();
        assert_eq!(cells.first(), Some(&(0, 0)));
        assert_eq!(cells.last(), Some(&(5, 2)));
        assert_eq!(cells.len(), 6);
    }

    #[test]
    fn a_flood_stays_inside_its_area() {
        let wall = |(x, _): Point| u8::from(x == 2);
        assert_eq!(flood((5, 2), (0, 0), wall).len(), 4);
        assert!(flood((5, 2), (-1, 0), wall).is_empty());
    }
}
