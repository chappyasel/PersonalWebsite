import Testing
@testable import Chappy

@MainActor
struct ShelfPlaceTests {
    @Test func aFoldGoesBackToTheBookOnScreen() {
        let place = ShelfPlace()
        place.saw("dune", of: ["dune"], at: 366)
        // iOS reports the new width's covers before the width itself.
        place.saw("emma", of: ["emma"], at: 835)
        #expect(place.widthChanged(from: 366) == "dune")
        place.settled(at: 835)
        #expect(place.widthChanged(from: 835) == "dune")
    }

    @Test func aSecondFoldBeforeTheFirstSettlesKeepsTheBook() {
        let place = ShelfPlace()
        place.saw("dune", of: ["dune"], at: 366)
        _ = place.widthChanged(from: 366)
        place.saw("emma", of: ["emma"], at: 835)
        #expect(place.widthChanged(from: 835) == "dune")
    }

    @Test func aShelfAtItsTopStaysThere() {
        let place = ShelfPlace()
        place.saw("dune", of: ["dune"], at: 366)
        place.saw(nil, of: ["dune"], at: 366)
        #expect(place.widthChanged(from: 366) == nil)
    }

    @Test func foldsDoNotDrift() {
        let place = ShelfPlace()
        place.saw("dune", of: ["dune", "emma"], at: 366)
        _ = place.widthChanged(from: 366)
        place.settled(at: 835)
        // Dune is third in its row of five.
        place.saw("beloved", of: ["beloved", "circe", "dune", "emma"], at: 835)
        #expect(place.widthChanged(from: 835) == "dune")
    }

    @Test func aScrollChoosesANewPlace() {
        let place = ShelfPlace()
        place.saw("dune", of: ["dune", "emma"], at: 366)
        _ = place.widthChanged(from: 366)
        place.settled(at: 835)
        place.moved()
        place.saw("beloved", of: ["beloved", "circe", "dune", "emma"], at: 835)
        #expect(place.widthChanged(from: 835) == "beloved")
    }

    @Test func aScrollBeforeAFoldSettlesIsThePlace() {
        let place = ShelfPlace()
        place.saw("dune", of: ["dune"], at: 366)
        _ = place.widthChanged(from: 366)
        place.released()
        place.saw("beloved", of: ["beloved", "circe"], at: 835)
        #expect(place.widthChanged(from: 835) == "beloved")
    }
}
