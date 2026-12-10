import { getDb } from "../db/connect.js";
import { getAllTrips, getTripById, getTripRegions, getTripSeasons, createTrip, updateTrip, deleteTrip } from "../models/trips.js";

export async function getTripsApi(req, res) {
  try {
    const parsePositiveInteger = (value, defaultValue) => {
      if (value === undefined) return defaultValue;
      if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed) || parsed < 1) return null;
      return parsed;
    };

    const page = parsePositiveInteger(req.query.page, 1);
    const limit = parsePositiveInteger(req.query.limit, 10);

    if (page === null || limit === null || limit > 50) {
      return res.status(400).json({
        errors: [{ message: "page and limit must be valid positive numbers. Maximum limit is 50." }]
      });
    }

    const offset = (page - 1) * limit;
    if (!Number.isSafeInteger(offset)) {
      return res.status(400).json({
        errors: [{ message: "Pagination offset is too large." }]
      });
    }

    const allowedSortFields = ['name', 'duration', 'distance', 'price'];
    if (req.query.sort && !allowedSortFields.includes(req.query.sort)) {
      return res.status(400).json({
        errors: [{ message: "sort field is not supported." }]
      });
    }
    const sort = req.query.sort || 'name';

    const allowedOrders = ['asc', 'desc'];
    if (req.query.order && !allowedOrders.includes(req.query.order)) {
      return res.status(400).json({
        errors: [{ message: "order must be either 'asc' or 'desc'." }]
      });
    }
    const order = req.query.order || 'asc';

    const filter = {};
    if (req.query.region) filter.region = req.query.region;
    if (req.query.season) filter.bestSeason = req.query.season;

    if (req.query.q) {
      if (typeof req.query.q !== 'string') {
        return res.status(400).json({
          errors: [{ message: "q must be a single string." }]
        });
      }
      const searchText = req.query.q.trim();
      if (searchText.length > 100) {
        return res.status(400).json({
          errors: [{ message: "q must be 100 characters or fewer." }]
        });
      }
      if (searchText.length > 0) {
        const escapedSearch = searchText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter.$or = [
          { name: { $regex: escapedSearch, $options: 'i' } },
          { description: { $regex: escapedSearch, $options: 'i' } }
        ];
      }
    }

    const { trips, totalItems } = await getAllTrips({ filter, page, limit, sort, order });
    const totalPages = Math.ceil(totalItems / limit);

    return res.status(200).json({
      data: trips,
      query: {
        q: req.query.q || null,
        region: req.query.region || null,
        season: req.query.season || null,
        sort,
        order
      },
      pagination: {
        page,
        limit,
        totalItems,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1
      }
    });
  } catch (error) {
    console.error("DATABASE ERROR:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
}

export async function getTripByIdApi(req, res) {
  try {
    const trip = await getTripById(req.params.id);
    if (!trip) {
      return res.status(404).json({ message: "Trip not found" });
    }
    return res.status(200).json(trip);
  } catch (error) {
    console.error("DATABASE ERROR:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
}

export async function renderTripsPage(req, res, next) {
  try {
    const regions = await getTripRegions();
    const seasons = await getTripSeasons();
    res.render("trips/list", {
      title: "Scenic Train Trips",
      regions,
      seasons,
      query: req.query || {}
    });
  } catch (error) {
    next(error);
  }
}

export async function renderTripDetailsPage(req, res, next) {
  try {
    const trip = await getTripById(req.params.tripId);
    if (!trip) {
      return res.status(404).render("404");
    }
    const schedules = await getDb()
      .collection("schedules")
      .find({ tripId: req.params.tripId })
      .toArray();
    return res.render("trips/details", {
      title: 'Trip Details',
      details: { ...trip, schedules }
    });
  } catch (error) {
    return next(error);
  }
}

export async function createTripHandler(req, res) {
  try {
    const { id, name, region, startStation, endStation, duration, distance, bestSeason } = req.body;
    
    if (!id || !name || !region || !startStation || !endStation || duration === undefined) {
      return res.status(400).json({ 
        message: 'id, name, region, startStation, endStation, and duration are required' 
      });
    }
    
    const existing = await getTripById(id);
    if (existing) {
      return res.status(400).json({ message: 'Trip with this id already exists' });
    }
    
    const newTrip = { id, name, region, startStation, endStation, duration, distance, bestSeason };
    await createTrip(newTrip);
    
    return res.status(201).json(newTrip);
  } catch (error) {
    console.error('Error creating trip:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
}

export async function updateTripHandler(req, res) {
  try {
    const { name, region, startStation, endStation, duration, distance, bestSeason } = req.body;
    
    if (!name || !region) {
      return res.status(400).json({ message: 'name and region are required' });
    }
    
    const updatedData = { name, region, startStation, endStation, duration, distance, bestSeason };
    const result = await updateTrip(req.params.id, updatedData);
    
    if (result.matchedCount === 0) {
      return res.status(404).json({ message: 'Trip not found' });
    }
    
    return res.status(200).json({ id: req.params.id, ...updatedData });
  } catch (error) {
    console.error('Error updating trip:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
}

export async function deleteTripHandler(req, res) {
  try {
    const result = await deleteTrip(req.params.id);
    
    if (result.deletedCount === 0) {
      return res.status(404).json({ message: 'Trip not found' });
    }
    
    return res.status(204).send();
  } catch (error) {
    console.error('Error deleting trip:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
}