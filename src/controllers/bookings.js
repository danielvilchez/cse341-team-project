import { findUserById } from '../models/users.js';

import {
    createBooking,
    getBookingById,
    getPaginatedBookings,
    updateBooking,
    deleteBooking,
    getBookingsByPassengerEmail
} from '../models/bookings.js';

import { getTripById } from '../models/trips.js';
import { getAllTicketClasses, getTicketClassesForDay } from "../models/ticket-classes.js";
import { getSchedulesByTripId } from '../models/schedules.js';

import { getDb } from '../db/connect.js';
import { generateBookingCode } from '../includes/helpers.js';

// API-controller functions
const createBookingHandler = async (req, res) => {
    try {
        const requestBody = req.body || {};
        const bookingData = {
            id: generateBookingCode(),
            scheduleId: parseInt(requestBody.scheduleId),
            tripId: requestBody.tripId,
            ticketClass: requestBody.ticketClass,
            selectedDay: requestBody.selectedDay,
            passengers: requestBody.passengers
        };

        //validate that all fields exist
        if (!bookingData.scheduleId || !bookingData.tripId || !bookingData.ticketClass
          || !bookingData.selectedDay || !bookingData.passengers) {
            const err = new Error("missing a required field!");
            err.name = "ValidationError";
            throw err;
        }

        //valid day?
        const validDays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
        if(!validDays.some(day => day === bookingData.selectedDay)){
        	const err = new Error("Invalid Day");
        	err.name = "ValidationError";
            throw err;
        }
        const ticketClasses = await getTicketClassesForDay(bookingData.selectedDay);

        //ticket exist?
        if(!ticketClasses.some(ticketClass => ticketClass.class === bookingData.ticketClass)){
          const err = new Error("Invalid ticket class");
        	err.name = "ValidationError";
        	throw err;
        }

        ticketClasses.forEach(ticketClass => {
        	if(ticketClass.class === bookingData.ticketClass){
        		//invalidate the request if the ticket class is not available for that day
        		if(!ticketClass.days.some(day => day === bookingData.selectedDay)){
        			const err = new Error("Unavailable ticket class");
        			err.name = "ValidationError";
        			throw err;
        		}
        	}
        })

        //trip exists?
        const trip = await getTripById(bookingData.tripId);
        if (!trip) {
          const err = new Error("Invalid trip id");
          err.name = "ValidationError";
          throw err;
        }

        //schedule exists?
        const schedules = await getSchedulesByTripId(bookingData.tripId);
        if (!schedules || !schedules.some(schedule => schedule.id === bookingData.scheduleId)) {
          const err = new Error("Invalid schedule id");
          err.name = "ValidationError";
          throw err;
        }

        const booking = await createBooking(bookingData);
        return res.status(201).json({ booking });
    } catch (error) {
      if (error.name === 'ValidationError') {
            return res.status(400).json({ error: 'Invalid booking data' });
        }

        console.error('Error creating booking:', error);
        return res.status(500).json({ error: 'Failed to create booking' });
    }
};


const getAllBookingsHandler = async (req, res) => {
    try {
        const {
            page: pageParam = '1',
            limit: limitParam = '10',
            ticketClass,
            startDate,
            endDate
        } = req.query;

        const isValidPositiveInteger = (value) =>
            typeof value === 'string' && /^[1-9]\d*$/.test(value);

        if (
            !isValidPositiveInteger(pageParam) ||
            !isValidPositiveInteger(limitParam)
        ) {
            return res.status(400).json({
                error: 'Page and limit must be positive integers'
            });
        }

        const page = Number(pageParam);
        const limit = Number(limitParam);

        if (
            !Number.isSafeInteger(page) ||
            !Number.isSafeInteger(limit) ||
            limit > 100
        ) {
            return res.status(400).json({
                error: 'Page must be a safe integer and limit must be between 1 and 100'
            });
        }

        const validTicketClasses = ['standard', 'premium', 'first'];

        if (
            ticketClass !== undefined &&
            (typeof ticketClass !== 'string' ||
                !validTicketClasses.includes(ticketClass))
        ) {
            return res.status(400).json({
                error: 'Ticket class must be standard, premium, or first'
            });
        }

        const isValidDate = (value) => {
            if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
                return false;
            }

            const date = new Date(`${value}T00:00:00.000Z`);
            return !Number.isNaN(date.getTime()) &&
                date.toISOString().startsWith(value);
        };

        if (
            (startDate !== undefined && !isValidDate(startDate)) ||
            (endDate !== undefined && !isValidDate(endDate))
        ) {
            return res.status(400).json({
                error: 'Start date and end date must use the YYYY-MM-DD format and be valid dates'
            });
        }

        if (startDate && endDate && startDate > endDate) {
            return res.status(400).json({
                error: 'Start date cannot be after end date'
            });
        }

        const result = await getPaginatedBookings({
            page,
            limit,
            ticketClass,
            startDate,
            endDate
        });

        return res.status(200).json(result);
    } catch (error) {
        console.error('Error fetching bookings:', error);
        return res.status(500).json({ error: 'Failed to fetch bookings' });
    }
};

const getBookingByIdHandler = async (req, res) => {
    const { bookingId } = req.params;
    try {
        const booking = await getBookingById(bookingId);
        if (!booking) {
            return res.status(404).json({ error: 'Booking not found' });
        }
        return res.status(200).json({ booking });
    } catch (error) {
        console.error('Error fetching booking:', error);
        return res.status(500).json({ error: 'Failed to fetch booking' });
    }
};

// Get bookings belonging to the authenticated customer
const getMyBookingsHandler = async (req, res) => {
    try {
        const user = await findUserById(req.user.id);

        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        const bookings = await getBookingsByPassengerEmail(user.email);

        return res.status(200).json({ bookings });
    } catch (error) {
        console.error('Error fetching customer bookings:', error);
        return res.status(500).json({ error: 'Failed to fetch customer bookings' });
    }
};

// Update an existing booking
const updateBookingHandler = async (req, res) => {
    try {
        const { bookingId } = req.params;

        const booking = await getBookingById(bookingId);

        if (!booking) {
            return res.status(404).json({ error: 'Booking not found' });
        }

        // Customers can only update their own bookings.
        if (req.user.role !== 'admin') {
            const user = await findUserById(req.user.id);

            if (!user) {
                return res.status(401).json({ error: 'Authentication required' });
            }

            const ownsBooking = booking.passengers.some(
                (passenger) =>
                    passenger.email.toLowerCase() === user.email.toLowerCase()
            );

            if (!ownsBooking) {
                return res.status(403).json({ error: 'Forbidden' });
            }
        }

        const allowedFields = [
            'scheduleId',
            'tripId',
            'ticketClass',
            'selectedDay',
            'passengers'
        ];

        const updates = {};

        for (const field of allowedFields) {
            if (Object.prototype.hasOwnProperty.call(req.body || {}, field)) {
                updates[field] = req.body[field];
            }
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ error: 'No valid fields provided' });
        }

        const updatedBooking = await updateBooking(bookingId, updates);

        return res.status(200).json({ booking: updatedBooking });
    } catch (error) {
        if (error.name === 'ValidationError') {
            return res.status(400).json({ error: 'Invalid booking data' });
        }

        console.error('Error updating booking:', error);
        return res.status(500).json({ error: 'Failed to update booking' });
    }
};

// Delete an existing booking
const deleteBookingHandler = async (req, res) => {
    try {
        const { bookingId } = req.params;

        const booking = await getBookingById(bookingId);

        if (!booking) {
            return res.status(404).json({ error: 'Booking not found' });
        }

        // Customers can only delete their own bookings.
        if (req.user.role !== 'admin') {
            const user = await findUserById(req.user.id);

            if (!user) {
                return res.status(401).json({ error: 'Authentication required' });
            }

            const ownsBooking = booking.passengers.some(
                (passenger) =>
                    passenger.email.toLowerCase() === user.email.toLowerCase()
            );

            if (!ownsBooking) {
                return res.status(403).json({ error: 'Forbidden' });
            }
        }

        await deleteBooking(bookingId);

        return res.status(204).send();
    } catch (error) {
        console.error('Error deleting booking:', error);
        return res.status(500).json({ error: 'Failed to delete booking' });
    }
};

const bookingsAdminPage = (req, res) => {
    return res.status(200).render('bookings', {
        title: 'Bookings Admin'
    });
};

// HTML pages controllers
const bookingPage = async (req, res, next) => {
    const { scheduleId } = req.params;

    try {
        const db = getDb();
        const schedule = await db.collection('schedules').findOne({ id: Number(scheduleId) });
        if (!schedule || !schedule.status) {
            const error = new Error('Schedule not found or unavailable');
            error.status = 404;
            return next(error);
        }
        const trip = await getTripById(schedule.tripId);
        if (!trip) {
            const error = new Error('Trip not found');
            error.status = 404;
            return next(error);
        }
        const ticketClasses = await getAllTicketClasses();

        if (ticketClasses.length === 0) {
            const error = new Error('No ticket classes found');
            error.status = 404;
            return next(error);
        }

        const ticketOptions = ticketClasses.map((ticketClass) => ({
            class: ticketClass.class,
            name: ticketClass.name,
            price: trip.distance * ticketClass.pricePerKm,
            amenities: ticketClass.amenities,
            description: ticketClass.description
        }));

        return res.status(200).render('trips/book', {
            title: 'Book Trip',
            schedule,
            ticketOptions,
        });
    } catch (error) {
        return next(error);
    }
};

const processBookingRequest = async (req, res, next) => {
    try {
        const bookingData = {
            id: generateBookingCode(),
            scheduleId: parseInt(req.body.scheduleId),
            tripId: req.body.tripId,
            ticketClass: req.body.ticketClass,
            selectedDay: req.body.selectedDay,
            passengers: req.body.passengers
        };

        //validate that all fields exist
        if (!bookingData.scheduleId || !bookingData.tripId || !bookingData.ticketClass
          || !bookingData.selectedDay || !bookingData.passengers) {
            const err = new Error("missing a required field!");
            err.name = "ValidationError";
            throw err;
        }

        //valid day?
        const validDays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
        if(!validDays.some(day => day === bookingData.selectedDay)){
        	const err = new Error("Invalid Day");
        	err.name = "ValidationError";
            throw err;
        }
        const ticketClasses = await getTicketClassesForDay(bookingData.selectedDay);

        //ticket exist?
        if(!ticketClasses.some(ticketClass => ticketClass.class === bookingData.ticketClass)){
        	const err = new Error("Invalid ticket class");
        	err.name = "ValidationError";
        	throw err;
        }
        ticketClasses.forEach(ticketClass => {
        	if(ticketClass.class === bookingData.ticketClass){
        		//invalidate the request if the ticket class is not available for that day
        		if(!ticketClass.days.some(day => day === bookingData.selectedDay)){
        			const err = new Error("Unavailable ticket class");
        			err.name = "ValidationError";
        			throw err;
        		}
        	}
        })

        //trip exists?
        const trip = await getTripById(bookingData.tripId);
        if (!trip) {
          const err = new Error("Invalid trip id");
          err.name = "ValidationError";
          throw err;
        }

        //schedule exists?
        const schedules = await getSchedulesByTripId(bookingData.tripId);
        if (!schedules || !schedules.some(schedule => schedule.id === bookingData.scheduleId)) {
          const err = new Error("Invalid schedule id");
          err.name = "ValidationError";
          throw err;
        }


        const booking = await createBooking(bookingData);

        return res.redirect(302, `/trips/confirmation/${booking.id}`);
    } catch (error) {
        if (error.name === 'ValidationError') {
            return res.status(400).json({ error: 'Invalid booking data' });
        }
        return next(error);
    }
};

const confirmationPage = async (req, res, next) => {
    try {
        const { bookingId } = req.params;
        const booking = await getBookingById(bookingId);

        if (!booking) {
            const error = new Error('Booking not found');
            error.status = 404;
            return next(error);
        }

        return res.status(200).render('trips/confirm', {
            title: 'Trip Confirmation',
            booking
        });
    } catch (error) {
        return next(error);
    }
};

export {
    createBookingHandler,
    getAllBookingsHandler,
    getBookingByIdHandler,
    getMyBookingsHandler,
    updateBookingHandler,
    deleteBookingHandler,
    bookingsAdminPage,
    bookingPage,
    processBookingRequest,
    confirmationPage
};